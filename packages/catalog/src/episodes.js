/**
 * « Générer l'épisode » (podcast, série courte, vidéo faceless, conte animé et pub produit) : les modèles vidéo capables de faire un épisode, le
 * découpage de sa durée en clips bornés par les capacités du modèle, l'assemblage des clips par fusions enchaînées et le devis
 * (clips + fusions). Pur, sans dépendance : l'API s'en sert pour le prix facturé (apps/api/src/episodes.js), le site pour l'afficher avant le clic.
 *
 * Un épisode = un seul clip texte → vidéo avec son natif (dialogue synchronisé aux lèvres), facturé comme une génération ordinaire. Les
 * exécutions d'avant cette règle (une à plusieurs minutes) ont N clips, puis 0 à k fusions `video-project-editor` (fal-ai/ffmpeg-api/merge-videos, 2 à 6 vidéos par appel). Chaque clip et chaque fusion
 * est arrondi au dixième séparément, comme la facturation : le devis est leur somme.
 */
import { VIDEO_MODELS, videoCost } from './models.js'
import { findTool, toolCost } from './tools.js'
import { NARRATED_KINDS, STILLS_ENGINE, STILLS_IMAGES_PER_PART, STILLS_PART_SECS, STILLS_SECONDS, isDirect, isNarrated, isStills, stillsSecondsFor } from './stills.js'

export { NARRATED_KINDS, STILLS_SECONDS, isDirect, isNarrated, stillsSecondsFor }

export const MERGE_TOOL = 'video-project-editor'
const merger = findTool(MERGE_TOOL)
export const MERGE_MAX = merger.inputs[0].max // vidéos par fusion (6)

/** Modèle proposé par défaut : Happy Wan, le seul qui va jusqu'à 45 s. */
export const EPISODE_DEFAULT_MODEL = 'happy-wan'

/** Les productions qui se génèrent épisode par épisode. */
export const EPISODE_KINDS = ['drama', 'podcast', 'faceless', 'conte', 'pub']

/**
 * Durées d'une vidéo en clip animé, en secondes : une vidéo est un seul clip, chaque modèle propose celles qu'il sait faire d'une traite
 * (clipSecondsFor). « Images + voix off » (moteur `stills`, faceless et conte seulement) a les siennes, en minutes (stillsSecondsFor).
 */
export const CLIP_SECONDS = [10, 15, 20, 30, 45]
/** Durée d'un clip sans choix de l'utilisateur, par `kind`. */
export const CLIP_SECONDS_DEFAULT = { drama: 30, podcast: 45, faceless: 30, conte: 30, pub: 15 }
/** Durée d'un clip telle qu'elle s'enregistre (`format.seconds`) : une de CLIP_SECONDS, la plus proche en dessous (60 ou 90 s d'avant : 45), sinon celle du `kind`. */
export function clipSeconds(v, kind) {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN
  return CLIP_SECONDS.filter((s) => s <= n).at(-1) ?? CLIP_SECONDS_DEFAULT[kind]
}

/**
 * Bornes par défaut (l'API les lit dans son environnement : MAX_EPISODE_COST, MAX_EPISODE_PARTS) : `cost`, devis maximal d'un
 * épisode en cauris ;
 * `parts`, clips d'épisode actifs à la fois par compte (et clips d'un même épisode) ; `script`, caractères d'un script d'épisode
 * (podcast et série ; voir scriptMax) ; `stills` (MAX_EPISODE_SLOTS), générations d'épisode actives à la fois par compte pour une
 * vidéo « Images + voix off » (10 min : 60 images et 10 voix, 70 générations).
 */
export const EPISODE_LIMITS = { cost: 2000, parts: 30, script: 6000, stills: 80 }

/**
 * Caractères d'un script d'épisode, par `kind`, quand ils diffèrent de EPISODE_LIMITS.script : 15 000 pour la vidéo faceless (un
 * script « Images + voix off » de 10 min fait environ 12 000 caractères, lignes d'images et marqueurs compris) et pour le conte
 * animé (5 min font déjà environ 6 000 caractères, au-delà de EPISODE_LIMITS.script).
 */
export const SCRIPT_MAX_BY_KIND = { faceless: 15000, conte: 15000 }
/** Longueur maximale du script d'un épisode de ce `kind`. */
export const scriptMax = (kind) => (Object.hasOwn(SCRIPT_MAX_BY_KIND, kind) ? SCRIPT_MAX_BY_KIND[kind] : EPISODE_LIMITS.script)

/**
 * Longueur maximale du texte envoyé pour un clip quand le modèle n'annonce pas la sienne (`caps.promptMax`, Happy Wan : 25 000) :
 * prudente, un texte plus long serait refusé par le fournisseur après le débit (puis remboursé).
 */
export const EPISODE_PROMPT_MAX = 2500

const round = (n) => Math.round(n * 10) / 10

/**
 * Modèle capable de faire un épisode : texte → vidéo (aucune image de départ exigée), son natif (`audio` toggle ou always, pas
 * fourni par un fichier), durée réglable par une plage (min/max, pas une liste de valeurs ni la durée d'un audio), résolutions au
 * choix, formats 9:16 et 16:9 (ceux des productions), capacités vérifiées.
 */
export function isEpisodeModel(m) {
  const c = m?.caps
  if (!c || m.verified === false) return false
  if (!['text', 'both'].includes(m.input) || c.startFrame === 'required' || c.audioRef === 'required') return false
  if (!['toggle', 'always'].includes(c.audio)) return false
  const d = c.duration
  if (!d || d.values || d.fromAudio || !Number.isFinite(d.min) || !Number.isFinite(d.max) || d.max < d.min) return false
  if (!Array.isArray(c.resolutions) || !c.resolutions.length) return false
  return Array.isArray(c.ratios) && ['9:16', '16:9'].every((r) => c.ratios.includes(r))
}

/** Les modèles d'épisode, Happy Wan d'abord, puis dans l'ordre du catalogue. */
export const EPISODE_MODELS = VIDEO_MODELS.filter(isEpisodeModel).sort((a, b) => (b.id === EPISODE_DEFAULT_MODEL) - (a.id === EPISODE_DEFAULT_MODEL))
export const findEpisodeModel = (id) => EPISODE_MODELS.find((m) => m.id === id) ?? null
/** Les modèles proposés pour ce `kind` : tous, sauf pour une pub, seulement ceux qui prennent des photos (le vrai produit doit pouvoir y être). */
export const episodeModelsFor = (kind) => (kind === 'pub' ? EPISODE_MODELS.filter((m) => m.caps.references?.images > 0) : EPISODE_MODELS)

/** Durées que ce modèle fait en un clip (modèle inconnu ou absent : celles du modèle par défaut). */
export function clipSecondsFor(modelId) {
  const { min, max } = (findEpisodeModel(modelId) ?? findEpisodeModel(EPISODE_DEFAULT_MODEL)).caps.duration
  return CLIP_SECONDS.filter((s) => s >= min && s <= max)
}

/** Ce que le site affiche du choix de modèle (puces de résolution, bornes d'un clip, durées, fournisseur). */
export const episodeModelView = (m) => ({
  id: m.id, name: m.name, provider: m.provider ?? 'fal', resolutions: [...m.caps.resolutions],
  clip: { min: m.caps.duration.min, max: m.caps.duration.max }, seconds: clipSecondsFor(m.id), promptMax: promptLimit(m),
  files: { images: m.caps.references?.images ?? 0, audios: m.caps.references?.audios ?? 0 },
})

/** Longueur maximale du texte d'un clip pour ce modèle. */
export const promptLimit = (m) => m.caps.promptMax ?? EPISODE_PROMPT_MAX

/**
 * Résolution par défaut : 720p pour la série (verticale, vue sur téléphone), 480p, moins cher, pour le podcast, la vidéo faceless et le conte
 *  ; à défaut, la plus basse du modèle.
 */
export function defaultResolution(kind, m) {
  const want = kind === 'drama' ? '720p' : '480p'
  return m.caps.resolutions.includes(want) ? want : m.caps.resolutions[0]
}

/**
 * Durée d'un épisode avec ce modèle, en secondes. « Images + voix off » : les minutes du format (`format.minutes`). Clip animé : la durée
 * choisie (`format.seconds`), ramenée à la plus longue que le modèle fait en un clip ; le choix, lui, reste enregistré tel quel et
 * revient avec un modèle qui va plus loin. Podcast : cette durée, autant de fois que de séquences (`format.sequences`). null pour une
 * production qui ne se génère pas.
 */
export function episodeSeconds(kind, data, modelId) {
  if (!EPISODE_KINDS.includes(kind)) return null
  const f = data?.format ?? {}
  if (isNarrated(kind) && isStills(modelId)) return Number(f.minutes) > 0 ? Math.round(Number(f.minutes) * 60) : null
  return sequenceSeconds(kind, data, modelId) * sequencesOf(kind, data)
}

/** Nombre de séquences d'un podcast : autant de clips de la même durée, faits en même temps puis collés. Une seule par défaut. */
export const PODCAST_SEQUENCES = [1, 2, 4, 6]
/** Séquences choisies pour cette production ; toujours une seule hors podcast. */
export const sequencesOf = (kind, data) => (kind === 'podcast' && PODCAST_SEQUENCES.includes(data?.format?.sequences) ? data.format.sequences : 1)
/** Durée d'une séquence, donc d'un clip : la durée choisie, ramenée à la plus longue que ce modèle fait en un clip. */
export function sequenceSeconds(kind, data, modelId) {
  const wanted = clipSeconds(data?.format?.seconds, kind)
  return clipSecondsFor(modelId).filter((s) => s <= wanted).at(-1)
}

/** Durée proposée pour ce `kind` avec ce modèle ? « Images + voix off » (faceless et conte) suit stillsSecondsFor, un clip animé clipSecondsFor. */
export const allowedSeconds = (kind, secs, modelId) =>
  (isStills(modelId) ? stillsSecondsFor(kind).includes(secs) : EPISODE_KINDS.includes(kind) && clipSecondsFor(modelId).includes(secs))

/**
 * Découpe `total` secondes en clips entiers, aussi égaux que possible, chacun dans [min, max] : le moins de clips possible
 * (ceil(total / max)), les secondes en trop sur les premiers. 300 s avec 45 s au plus : six de 43 et un de 42. null si c'est impossible.
 * `clips` : le nombre de clips voulu (séquences d'un podcast : 2 × 20 s restent deux clips, même si le modèle en fait 40 d'un coup).
 */
export function splitSecs(total, { min, max }, clips) {
  if (!Number.isInteger(total) || total <= 0 || !(max >= 1)) return null
  const n = clips ?? Math.ceil(total / Math.floor(max))
  const base = Math.floor(total / n)
  const extra = total % n
  const parts = Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0))
  return parts.every((s) => s >= min && s <= max) ? parts : null
}

/**
 * Fusions enchaînées pour `n` clips, `max` vidéos par appel : la première prend les clips 1 à `max`, chaque suivante le résultat de
 * la précédente et jusqu'à `max - 1` clips de plus. Rend [{ clips: [indices], previous }] ; aucune pour un seul clip.
 * 7 clips : [0…5], puis (résultat + 6). 14 clips : 3 fusions.
 */
export function mergeStages(n, max = MERGE_MAX) {
  const stages = []
  let next = 0
  for (;;) {
    const previous = stages.length > 0
    const left = n - next
    if (left <= 0 || (!previous && left < 2)) break
    const take = Math.min(max - (previous ? 1 : 0), left)
    stages.push({ clips: Array.from({ length: take }, (_, i) => next + i), previous })
    next += take
  }
  return stages
}

/** Prix d'une fusion (outil facturé à l'appel, prix provisoire de 0,01 $ : 0,4 cauri). */
export const mergeCost = () => toolCost(merger, {})

/** Prix d'un clip : celui que calcule l'API pour la même génération (son compris, résolution du modèle). */
export const clipCost = (m, secs, resolution) => videoCost(m, secs, resolution, { sound: true })

/**
 * Plan et devis d'un épisode : { ok: true, modelId, resolution, seconds, parts: [{ secs, cost }], merges: [{ clips, previous, cost }],
 * cost } ou { ok: false, error } (`unknown_model`, `unsupported_resolution`, `invalid_duration`). `clips` : voir splitSecs.
 */
export function episodePlan({ modelId, resolution, seconds, clips }) {
  const m = findEpisodeModel(modelId)
  if (!m) return { ok: false, error: 'unknown_model' }
  if (!m.caps.resolutions.includes(resolution)) return { ok: false, error: 'unsupported_resolution' }
  const secs = splitSecs(seconds, m.caps.duration, clips)
  if (!secs) return { ok: false, error: 'invalid_duration' }
  const parts = secs.map((s) => ({ secs: s, cost: clipCost(m, s, resolution) }))
  const merges = mergeStages(parts.length).map((s) => ({ ...s, cost: mergeCost() }))
  const cost = round([...parts, ...merges].reduce((n, x) => n + x.cost, 0))
  return { ok: true, modelId: m.id, resolution, seconds, parts, merges, cost }
}

/** Devis de chaque modèle et de chaque résolution pour une durée : { [modelId]: { [résolution]: cauris } }. */
export function episodeQuotes(seconds) {
  return Object.fromEntries(EPISODE_MODELS.map((m) => [m.id, Object.fromEntries(m.caps.resolutions.map((r) => {
    const p = episodePlan({ modelId: m.id, resolution: r, seconds })
    return [r, p.ok ? p.cost : null]
  }))]))
}

/* Fichiers de l'utilisateur et demande d'une vidéo faceless ---------------------------------------------------------------- */

/** Fichiers joints à une vidéo faceless, au plus (quatre lignes de cinq vignettes dans le panneau). */
export const EPISODE_FILES_MAX = 20

/**
 * Ce qu'un modèle prend des fichiers joints : { images, audios }. « Images + voix off » : des photos seulement, une par image de la
 * vidéo au plus ; clips animés : les références du modèle. Aucune vidéo : une vidéo de référence change le prix de chaque clip. Pub
 * (`kind`) : les photos du produit seulement.
 */
export function fileCaps(modelId, seconds, kind) {
  if (isStills(modelId)) return { images: Math.max(0, Math.round((seconds || 0) / STILLS_PART_SECS) * STILLS_IMAGES_PER_PART), audios: 0 }
  const r = findEpisodeModel(modelId)?.caps.references
  return { images: r?.images ?? 0, audios: kind === 'pub' ? 0 : r?.audios ?? 0 }
}

/** Les fichiers ([{ kind, … }]) que ce modèle utilisera, dans leur ordre : { used, unused }. */
export function sortFiles(files, modelId, seconds, kind) {
  const caps = fileCaps(modelId, seconds, kind)
  const left = { image: caps.images, audio: caps.audios, video: 0 }
  const used = []
  const unused = []
  for (const f of files ?? []) (left[f.kind]-- > 0 ? used : unused).push(f)
  return { used, unused }
}

/** Hachage court et synchrone (cyrb53), le même au navigateur et au serveur ; sert à comparer, jamais à protéger. */
function shortHash(s) {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/**
 * Empreinte de la demande dont un script est tiré : l'idée de la vidéo, le concept et le déroulé de la chaîne, la durée et le découpage
 * du modèle choisi. Différente de celle gardée avec le script : la vidéo demande un nouveau script. Le titre (proposé par l'IA avec le
 * script), le style, la voix et les fichiers n'en font pas partie : ils ne changent pas le texte à dire. Podcast et série : deux moitiés,
 * « épisode-commun » : ce qui est à l'épisode (description, durée, découpage), puis ce que tous partagent et que le script cite (l'histoire,
 * le déroulé, les noms des animateurs, les personnages, les décors). `ownBrief` : la première seule.
 */
export function scriptBrief({ kind, data, ep, modelId }) {
  const flat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
  const seconds = episodeSeconds(kind, data, modelId)
  const stills = isStills(modelId)
  const parts = stills ? Math.round((seconds ?? 0) / STILLS_PART_SECS) : sequencesOf(kind, data)
  const outline = (data?.outline ?? []).map((o) => [flat(o.title), flat(o.duration)])
  if (!isDirect(kind)) {
    const shared = kind === 'podcast' ? [(data?.hosts ?? []).map((h) => flat(h.name))]
      : [(data?.cast ?? []).map((c) => [flat(c.name), flat(c.role)]), (data?.sets ?? []).map((s) => [flat(s.name), flat(s.desc)])]
    return `${shortHash(JSON.stringify([flat(ep?.summary), seconds, parts]))}-${shortHash(JSON.stringify([flat(data?.concept), outline, ...shared]))}`
  }
  return shortHash(JSON.stringify([
    flat(ep?.summary), flat(data?.concept), outline, seconds, stills ? STILLS_ENGINE.id : 'clips', parts,
    ...(data?.recit ? [data.recit] : []), // animation : « Conte » ou « Libre »
  ]))
}
/** Un script raconté (vidéo faceless, animation) se reconnaît à ses lignes « Narrateur : … » ou « Conteur : … », celles que l'IA écrit. */
export const isToldScript = (text) => /^[ \t]*(?:narrat(?:eur|rice)|conteu(?:r|se))[ \t]*:/imu.test(String(text ?? '').replace(/\u00a0/g, ' '))
/** Ce texte est-il la demande elle-même (la description de l'épisode, sinon son titre), aux espaces près ? */
export function isOwnRequest(text, ep) {
  const flat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
  const ask = flat(ep?.summary) || flat(ep?.title)
  return Boolean(ask) && flat(text) === ask
}
/** La part d'une empreinte qui est à l'épisode lui-même (voir scriptBrief) ; vidéo faceless et animation : l'empreinte entière. */
export const ownBrief = (brief) => String(brief ?? '').split('-')[0]

/**
 * Ce qui se garde avec un script : l'empreinte de sa demande et celle du texte (« demande.texte »), suivies de celles des scripts qu'il a
 * remplacés (BRIEFS_KEPT en tout, le plus récent d'abord, séparées par une espace) : l'ancien script remis en place retrouve sa demande.
 * « demande.texte.? » : script dont on ne sait pas s'il a été écrit ou retouché à la main (d'avant ces empreintes, ou modifié depuis).
 * `past` : ce qui était gardé, `before` : le script remplacé. `readBrief` relit : { brief, edited } (`edited` : le script porte, ou peut
 * porter, des modifications à la main) ; null sans empreinte gardée.
 */
const BRIEFS_KEPT = 4
const textHash = (script) => shortHash(String(script ?? ''))
export function keptBrief(brief, script, { past = null, before = null } = {}) {
  const was = String(before ?? '').trim() ? readBrief(past, before) : null
  const entries = [`${brief}.${textHash(script)}`, ...(was ? [`${was.brief}.${textHash(before)}${was.edited ? '.?' : ''}`] : []), ...(typeof past === 'string' && past ? past.split(' ') : [])]
  const text = (x) => x.split('.')[1]
  return entries.filter((x, i) => entries.findIndex((y) => text(y) === text(x)) === i).slice(0, BRIEFS_KEPT).join(' ')
}
/** Empreinte d'un script d'avant ces empreintes : on le tient pour tiré de la demande `brief`. */
export const assumedBrief = (brief, script) => `${brief}.${textHash(script)}.?`
export function readBrief(kept, script) {
  if (typeof kept !== 'string' || !kept) return null
  const entries = kept.split(' ').map((x) => x.split('.'))
  const own = entries.find(([, text]) => text === textHash(script))
  return { brief: (own ?? entries[0])[0], edited: !own || own[2] === '?' }
}
