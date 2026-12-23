/**
 * « Générer l'épisode N » (podcast, série courte, série faceless et animation d'une production ; « la vidéo N » d'une faceless) :
 * règles et textes du parcours, sans React ni DOM (testés sous
 * Node, test/episodeRun.test.js). L'API (routes /productions/:id/episodes, apps/api/src/episodes.js) garde le script de chaque épisode,
 * découpe sa durée en clips d'un modèle vidéo à son natif, les assemble et facture ; le site choisit le modèle, la résolution et la
 * durée, affiche le prix réel avant le clic, suit la génération et montre la vidéo prête.
 * Le devis vient du serveur (GET : `quotes`) ; tant qu'il ne correspond pas aux réglages affichés (durée changée, pas encore relu),
 * le même calcul est fait ici avec le catalogue partagé (@studio/catalog/episodes), que le serveur refait au lancement (`expectedCost`).
 * Deux moteurs pour la vidéo faceless et l’animation (les `kind` racontés, `isNarrated`) : `clips` (clips vidéo animés à son natif,
 * comme le podcast et la série) et `stills` (« Images + voix off » : images fixes Nano Banana 2 et voix off ElevenLabs, assemblées ;
 * @studio/catalog/stills), le choix par défaut. Le site
 * propose le pseudo-modèle `stills` ; une génération lancée est figée en `stills:<voix>` (`episodes.model`), ramenée ici à
 * { id: 'stills', voice } pour reconnaître une relance (même moteur, même voix que `narrator.voiceId`).
 * Textes : espace insécable (\u00a0) avant « : » et « ; ».
 */
import {
  EPISODE_DEFAULT_MODEL, EPISODE_LIMITS, EPISODE_MODELS, EPISODE_SECONDS, allowedSeconds, defaultResolution, episodeModelView, episodePlan,
  episodeSeconds, findEpisodeModel, scriptMax,
} from '@studio/catalog/episodes'
import {
  STILLS_ENGINE, STILLS_IMAGES_PER_PART, STILLS_PART_SECS, STILLS_RESOLUTION_LABELS, isNarrated, isStills, parseStillsModel, stillsModelId,
  stillsModelView, stillsQuote, stillsSecondsFor, stillsVoice,
} from '@studio/catalog/stills'
import { VOICES } from '@studio/catalog/voices'
import { CONTE_FORMAT } from './conteData.js'
import { DRAMA_FORMAT } from './dramaData.js'
import { FACELESS_FORMAT } from './facelessData.js'
import { PODCAST_FORMAT } from './podcastData.js'
import { nounForms } from './projectKit.js'
import { fcfa, shortfall } from './topups.js'

export { EPISODE_LIMITS, episodeSeconds, scriptMax }

/* Moteurs de la vidéo faceless et du conte animé ----------------------------------------------------------------------------- */

/** Le moteur « Images + voix off » (images fixes et voix ElevenLabs) ; tout autre modèle d'épisode est du moteur `clips`. */
export const STILLS = STILLS_ENGINE.id
/** Moteur d'un modèle proposé (vue du serveur ou du catalogue) : 'stills' ou 'clips'. */
export const engineOf = (m) => (m?.engine === STILLS || isStills(m?.id) ? STILLS : 'clips')
/** Modèle d'une génération ramené au choix du site : 'stills:Brian' → 'stills' ; un modèle vidéo reste tel quel. */
export const runModelId = (id) => (isStills(id) ? STILLS : id ?? null)
/** Voix d'une génération « Images + voix off » (`run.model` 'stills:Brian', ou `run.voice`) ; null sinon. */
export const runVoice = (run) => parseStillsModel(run?.model)?.voice ?? (isStills(run?.model) && typeof run?.voice === 'string' ? run.voice : null)
/** Génération « Images + voix off » (son `run`, ou l'avancement des images que rend le serveur). */
export const isStillsRun = (e) => e?.run?.engine === STILLS || isStills(e?.run?.model) || (e?.images != null && typeof e.images === 'object' && e?.voices != null)
/**
 * Voix ElevenLabs du narrateur pour un lancement : `narrator.voiceId` de la production, sinon la voix par défaut du serveur
 * (`model.voiceDefault`), sinon celle du catalogue (Brian). Toujours une voix connue.
 */
export const narratorVoiceId = (data, model = null) => stillsVoice(data?.narrator?.voiceId || model?.voiceDefault)
/** Nom affiché d'une voix (« Brian »). */
export const voiceLabel = (id) => VOICES.find((v) => v.id === id)?.label ?? id
/** Modèle envoyé au lancement : `stills:<voix>` pour « Images + voix off » (la voix fait partie de la génération), l'identifiant sinon. */
export const launchModelId = (model, voice) => (engineOf(model) === STILLS ? stillsModelId(voice) : model?.id)
/** Modèle proposé par défaut : celui du serveur, sinon « Images + voix off » pour la vidéo faceless et le conte, Happy Wan pour le reste. */
export const episodeDefaultModel = (view, kind) => view?.defaultModel ?? (isNarrated(kind) ? STILLS : EPISODE_DEFAULT_MODEL)
/** Libellé d'une résolution : « Standard » (1K) et « HD » (2K) pour « Images + voix off », rien pour un modèle vidéo (« 480p » suffit). */
export const resolutionLabel = (m, r) => (engineOf(m) === STILLS ? m?.resolutionLabels?.[r] ?? STILLS_RESOLUTION_LABELS[r] ?? '' : '')

/** Une génération en cours (clips, puis assemblage) : pas de second lancement, la liste est relue régulièrement. */
export const RUNNING = ['busy', 'assembling']
export const isRunning = (e) => RUNNING.includes(e?.status)
/** L'épisode a sa vidéo assemblée et copiée (lecteur, téléchargement, partage). */
export const isReady = (e) => e?.status === 'ready' && Boolean(e.video?.url)

/**
 * Délai entre deux relectures pendant une génération (ms) : chaque relecture fait aussi avancer l'épisode côté serveur (fusion suivante),
 * qui ne relit le fournisseur qu'une fois par minute ; onglet masqué, on ralentit.
 */
export const pollEvery = (hidden = false) => (hidden ? 60_000 : 15_000)

/**
 * Lecture des épisodes en échec (réseau coupé à l'ouverture du projet) : délai (ms) avant le nouvel essai automatique, d'après le
 * nombre d'essais déjà ratés à la suite (2 s, 5 s, 15 s, puis toutes les 30 s tant que le panneau est ouvert).
 */
export const LOAD_RETRY = [2_000, 5_000, 15_000, 30_000]
export const loadRetryDelay = (failed = 0) => LOAD_RETRY[Math.min(Math.max(0, Math.trunc(failed) || 0), LOAD_RETRY.length - 1)]
/**
 * Les épisodes enregistrés de la production `id` sont-ils connus ? Oui une fois lus (`load` : 'ready'), et sans attendre pour une
 * production que le serveur n'a pas encore (`id` nul) ou qu'il vient de recevoir de cette page (`born` : son id) : elle n'a aucun
 * script enregistré. Tant que c'est non, le champ du script reste fermé : y taper, ou y faire écrire l'IA, remplacerait un script
 * enregistré que la page n'a pas encore affiché.
 */
export const episodesLoaded = ({ load, id = null, born = null }) => load === 'ready' || id == null || born === id
export const SCRIPT_LOADING_TEXT = 'Chargement du script…'
export const SCRIPT_LOAD_FAILED_TEXT = 'Le script n’a pas pu être chargé. Vérifie ta connexion ; un nouvel essai part tout seul.'
export const EPISODES_LOADING_TEXT = 'Chargement…'
export const EPISODES_LOAD_FAILED_TEXT = 'Chargement impossible : vérifie ta connexion.'

/** Sans API (moteur simulé, repli local) : rien n'est simulé ni facturé. */
export const NO_API_TEXT = 'La génération des épisodes demande d’être connecté au studio\u00a0: rien n’est lancé ni facturé ici.'
/** Le même selon le `kind` : « La génération des vidéos… » d'une série faceless, NO_API_TEXT sinon (animation comprise). */
export const noApiText = (kind) => (kind === 'faceless' ? NO_API_TEXT.replace('des épisodes', 'des vidéos') : NO_API_TEXT)
export const EMPTY_SCRIPT_TEXT = 'Écris le script ou fais-le écrire par l’IA.'
/** « Retour » alors qu'un script n'a pas pu être enregistré (useEpisodes.leave) : le panneau reste ouvert une fois. */
export const LEAVE_UNSAVED_TEXT = 'Un script n’a pas pu être enregistré (connexion\u00a0?)\u00a0: il est toujours dans son champ. Retour réessaie\u00a0; en cas de nouvel échec, tu quittes sans lui.'
/** Génération éteinte pendant que l'IA écrit le script : la vidéo suivra le nouveau script, pas l'ancien. */
export const SCRIPT_BUSY_TEXT = 'Script en cours d’écriture\u00a0: attends qu’il soit prêt pour générer.'
/** Ce qui ne se fait pas encore au montage (pas de ffmpeg) : visible, marqué « bientôt ». */
export const SOON = 'bientôt'

/** « 216,2 » : comme le solde (lib/jobs.jsx `jetons`). */
export const cauris = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
/** « 216,2 cauris », « 1 cauri » (le singulier couvre aussi 1,5). */
export const caurisWord = (n) => `${cauris(n)} cauri${n >= 2 ? 's' : ''}`
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const list = (xs, last = 'ou') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${last} ${xs.at(-1)}`)

/** L'unité générée d'un `kind` (voir lib/projectKit.js `unitWords`) : la vidéo d'une série faceless, l'épisode sinon (animation comprise). */
export const unitOf = (kind) => (kind === 'faceless' ? { noun: 'vidéo', feminine: true } : { noun: 'épisode', feminine: false })

/**
 * Mots des textes du parcours selon le `kind`, accordés et élidés (lib/projectKit.js `nounForms`) : « l’épisode » / « la vidéo »
 * (`the`), « Cet épisode » / « Cette vidéo » (`This`), « de l’épisode » / « de la vidéo » (`of`), « prêt » / « prête », « il » /
 * « elle »… `where` : où s'écrit la suite (l’onglet Émission, la Bible ; l’onglet Idée d'une vidéo faceless ou d'un épisode d'animation,
 * qui s'écrivent un par un, voir lib/tales.js) ; `suite` : ce qui s'y écrit (le podcast écrit toute la saison d'un coup, pas une
 * suite) ; `step` : l'étape de la génération (note de l'action du montage ; l’onglet Script des formats racontés).
 */
export function episodeWords(kind) {
  const w = nounForms(unitOf(kind))
  const words = { ...w, ready: `prêt${w.e}`, written: `écrit${w.e}` }
  if (isNarrated(kind)) return { ...words, suite: `les ${w.noun}s`, where: kind === 'faceless' ? '«\u00a0Décris ta vidéo\u00a0»' : 'l’onglet Idée', step: 'Onglet Script' }
  return {
    ...words, suite: kind === 'podcast' ? 'la saison' : 'la suite de la saison', where: kind === 'podcast' ? 'l’onglet Émission' : 'la Bible',
    step: 'Étape Épisodes',
  }
}

/* Réglages --------------------------------------------------------------------------------------------------------------- */

/**
 * Modèles proposés : ceux du serveur (disponibilité de leur fournisseur, résolution par défaut selon le `kind`), sinon ceux du
 * catalogue (avant la première réponse, ou sans API), tous supposés disponibles.
 */
export function episodeModels(view, kind) {
  if (Array.isArray(view?.models) && view.models.length) return view.models
  const clips = EPISODE_MODELS.map((m) => ({ ...episodeModelView(m), engine: 'clips', available: true, defaultResolution: defaultResolution(kind, m) }))
  // Vidéo faceless et conte : « Images + voix off » en premier (le choix par défaut, avec la voix par défaut du `kind`), puis les clips
  // vidéo animés, plus chers.
  return isNarrated(kind) ? [{ ...stillsModelView(kind), available: true }, ...clips] : clips
}

/**
 * Modèle et résolution retenus : le choix de l'utilisateur (`picked` : { model, resolution }), sinon ceux de la génération précédente
 * de l'épisode (`run`, pour qu'une relance reprenne là où elle s'est arrêtée ; `stills:Brian` est le choix `stills`), sinon le modèle
 * par défaut et sa résolution par défaut. Une résolution que le modèle n'a pas est ignorée. Rend { model (vue du modèle), resolution } ;
 * `model` null sans aucun modèle.
 */
export function episodeChoice({ models, defaultModel = EPISODE_DEFAULT_MODEL, picked = null, run = null }) {
  const find = (id) => (id ? models.find((m) => m.id === id) ?? null : null)
  const ran = runModelId(run?.model)
  const model = find(picked?.model) ?? find(ran) ?? find(defaultModel) ?? models[0] ?? null
  if (!model) return { model: null, resolution: null }
  const wanted = [picked?.model === model.id ? picked.resolution : null, ran === model.id ? run.resolution : null, model.defaultResolution]
  return { model, resolution: wanted.find((r) => r && model.resolutions.includes(r)) ?? model.resolutions[0] }
}

/**
 * Devis de l'épisode pour ces réglages : { cost, parts, merges, ok, error, secs (durée de chaque clip), seconds, local }.
 * Celui du serveur quand il a été calculé pour la même durée (`view.seconds`), sinon le même calcul avec le catalogue et les plafonds
 * connus (`local: true`). `error` : `duration_not_allowed`, `provider_unavailable`, `too_many_parts`, `clip_too_expensive`,
 * `too_expensive`, `invalid_duration`, `unknown_model` (null si le devis est bon).
 * « Images + voix off » : le devis du catalogue (`stillsQuote`, une voix d'un bloc de 1 000 caractères par partie : il ne dépend pas du
 * script), avec en plus `engine: 'stills'`, `images` et `voices` ; `secs` : une entrée de 60 s par partie, `merges` : l'assemblage.
 */
export function episodeQuote({ view = null, kind, data, model, resolution }) {
  const seconds = episodeSeconds(kind, data)
  if (model && engineOf(model) === STILLS) return stillsEpisodeQuote({ view, kind, model, resolution, seconds })
  const plan = model ? episodePlan({ modelId: model.id, resolution, seconds }) : { ok: false, error: 'unknown_model' }
  const secs = plan.ok ? plan.parts.map((p) => p.secs) : []
  const server = view && view.seconds === seconds ? view.quotes?.[model?.id]?.[resolution] : null
  if (server) return { cost: server.cost ?? null, parts: server.parts ?? secs.length, merges: server.merges ?? 0, ok: Boolean(server.ok), error: server.ok ? null : server.error ?? 'unknown_model', secs, seconds, local: false }
  const allowed = allowedSeconds(kind, seconds)
  if (!plan.ok) return { cost: null, parts: 0, merges: 0, ok: false, error: allowed ? plan.error : 'duration_not_allowed', secs, seconds, local: true }
  const limits = { cost: EPISODE_LIMITS.cost, parts: EPISODE_LIMITS.parts, clip: 600, ...(view?.limits ?? {}) }
  const error = !allowed ? 'duration_not_allowed'
    : model.available === false ? 'provider_unavailable'
      : plan.parts.length > limits.parts ? 'too_many_parts'
        : plan.parts.some((p) => p.cost > limits.clip) ? 'clip_too_expensive'
          : plan.cost > limits.cost ? 'too_expensive' : null
  return { cost: plan.cost, parts: plan.parts.length, merges: plan.merges.length, ok: !error, error, secs, seconds, local: true }
}

// Devis « Images + voix off » (voir episodeQuote) : celui du serveur pour la même durée, sinon celui du catalogue et les plafonds
// connus (`limits.stills` : générations actives à la fois, `limits.cost` : devis maximal).
function stillsEpisodeQuote({ view, kind, model, resolution, seconds }) {
  const plan = stillsQuote({ seconds, resolution })
  const secs = Array.from({ length: plan.parts }, () => STILLS_PART_SECS)
  const base = { engine: STILLS, secs, seconds, images: plan.images, voices: plan.voices }
  const server = view && view.seconds === seconds ? view.quotes?.[model.id]?.[resolution] : null
  if (server) {
    return {
      ...base, cost: server.cost ?? null, parts: server.parts ?? plan.parts, merges: 1, images: server.images ?? plan.images, voices: server.voices ?? plan.voices,
      ok: Boolean(server.ok), error: server.ok ? null : server.error ?? 'unknown_model', local: false,
    }
  }
  const allowed = allowedSeconds(kind, seconds, STILLS)
  if (!plan.ok) return { ...base, cost: null, parts: 0, merges: 0, ok: false, error: allowed ? plan.error : 'duration_not_allowed', local: true }
  const limits = { cost: EPISODE_LIMITS.cost, stills: EPISODE_LIMITS.stills, ...(view?.limits ?? {}) }
  const error = !allowed ? 'duration_not_allowed'
    : model.available === false ? 'provider_unavailable'
      : plan.items > limits.stills ? 'too_many_parts'
        : plan.cost > limits.cost ? 'too_expensive' : null
  return { ...base, cost: plan.cost, parts: plan.parts, merges: 1, ok: !error, error, local: true }
}

/**
 * Détail d'un modèle dans la ligne de réglage et la liste : « son natif · 2 à 45 s par clip », « 6 images par minute · voix ElevenLabs »
 * (« Images + voix off ») ; « indisponible » si son fournisseur l'est.
 */
export function modelDetail(m) {
  if (m.available === false) return 'indisponible'
  if (engineOf(m) === STILLS) return `${m.perPart?.images ?? STILLS_IMAGES_PER_PART} images par minute · voix ElevenLabs`
  return `son natif · ${m.clip.min} à ${m.clip.max}\u00a0s par clip`
}

/**
 * Détail court d'un modèle, sur une ligne de la feuille des modèles (téléphone) : « 6 images/min » pour « Images + voix off »,
 * « 2 à 45 s · 480p » pour un modèle vidéo (durée d'un clip, puis `resolution` : celle du prix affiché à côté) ; « indisponible »
 * quand son fournisseur ne répond pas.
 */
export function modelShort(m, resolution = null) {
  if (m.available === false) return 'indisponible'
  if (engineOf(m) === STILLS) return `${m.perPart?.images ?? STILLS_IMAGES_PER_PART} images/min`
  return [`${m.clip.min} à ${m.clip.max}\u00a0s`, resolution].filter(Boolean).join(' · ')
}

/**
 * Le modèle `m` génère-t-il le son de l'épisode (« Son ON ») ? Vrai pour un modèle de clips du catalogue à son natif (`audio` toggle ou
 * always) : l'API lance toujours les clips d'un épisode avec le son (`sound: true`, apps/api/src/episodes.js). Faux pour « Images +
 * voix off » (la voix vient d'ElevenLabs) et pour un modèle que le catalogue ne connaît pas : rien plutôt qu'un « Son ON » faux.
 */
export const nativeSound = (m) => Boolean(m) && engineOf(m) !== STILLS && ['toggle', 'always'].includes(findEpisodeModel(m.id)?.caps?.audio)

/** Le même pour une génération faite (`run.model`) : son modèle avait-il le son natif ? Faux s'il est inconnu. */
export const runSound = (run) => nativeSound(run?.model ? { id: runModelId(run.model) } : null)

/**
 * Nom du modèle qui a généré l'épisode (« Happy Wan »), d'après `run.model` et les modèles proposés (`models`, voir `episodeModels`),
 * sinon le catalogue ; null s'il est inconnu (ou « Images + voix off », qui n'est pas un modèle vidéo).
 */
export function runModelName(run, models = []) {
  const id = runModelId(run?.model)
  if (!id || id === STILLS) return null
  return (models ?? []).find((m) => m.id === id)?.name ?? findEpisodeModel(id)?.name ?? null
}

/**
 * « Images + voix off » d'une vidéo faceless, présenté en deux lignes comme la maquette : les images (Nano Banana, la ligne qui ouvre la
 * liste des modèles) et la voix off (ElevenLabs, avec la voix du narrateur `voice`, « Brian », si elle est connue). `model` : l'identifiant
 * du modèle du catalogue, pour son logo (lib/modelLogos.js).
 */
export const stillsRows = (voice = null) => [
  { id: 'image', model: STILLS_ENGINE.image, name: 'Nano Banana', detail: 'images' },
  { id: 'voice', model: STILLS_ENGINE.tts, name: 'ElevenLabs', detail: voice ? `voix off · ${voiceLabel(stillsVoice(voice))}` : 'voix off' },
]

/**
 * Durées d'un épisode proposées à l'étape Épisodes (les mêmes que dans la Bible ou l'Émission) : { id (valeur du format), seconds,
 * label, aria, allowed } ; `allowed` faux : le serveur ne génère pas encore cette durée (podcast de 10 min et plus, vidéo faceless de
 * 10 min en clips animés). `engine` : le moteur choisi pour la vidéo faceless ou le conte (« Images + voix off » va jusqu'à 10 min
 * pour la faceless ; un conte fait 3 ou 5 min avec les deux moteurs).
 */
const NARRATED_MINUTES = { faceless: FACELESS_FORMAT.minutes, conte: CONTE_FORMAT.minutes }
export function durationChoices(kind, engine = 'clips') {
  if (kind === 'drama') return DRAMA_FORMAT.seconds.map((s) => ({ id: s, seconds: s, label: `${s}\u00a0s`, aria: `${s} secondes`, allowed: allowedSeconds('drama', s) }))
  const k = isNarrated(kind) ? kind : 'podcast'
  const minutes = NARRATED_MINUTES[k] ?? PODCAST_FORMAT.minutes
  const eng = isNarrated(k) ? engine : 'clips'
  return minutes.map((m) => ({ id: m, seconds: m * 60, label: `${m}\u00a0min`, aria: `${m} minutes`, allowed: allowedSeconds(k, m * 60, eng) }))
}

/** Les durées générées, en toutes lettres : « 3 ou 5 min » (podcast, conte), « 3, 5 ou 8 min » (faceless), « 30, 45, 60 ou 90 s ». */
export function allowedText(kind, allowed = EPISODE_SECONDS[kind] ?? []) {
  if (kind === 'podcast' || isNarrated(kind)) return `${list(allowed.map((s) => String(Math.round(s / 60))))}\u00a0min`
  return `${list(allowed.map(String))}\u00a0s`
}
/** Les durées générées pour ce `kind` et ce moteur : « 3, 5, 8 ou 10 min » pour « Images + voix off » d'une faceless, « 3 ou 5 min » d'un conte. */
export const allowedFor = (kind, engine = 'clips') => (isNarrated(kind) && engine === STILLS ? stillsSecondsFor(kind) : EPISODE_SECONDS[kind] ?? [])

/**
 * Taille réelle de la vidéo pour une résolution et un cadre : « 720 × 1280 » (720p en 9:16), « 854 × 480 » (480p en 16:9) ; rien pour
 * une résolution d'images (« 1K », « 2K » : la taille exacte dépend du modèle d'images).
 */
export function videoSize(resolution, ratio) {
  const m = /^(\d+)p$/i.exec(String(resolution ?? ''))
  const short = m ? Number(m[1]) : NaN
  if (!Number.isFinite(short) || short <= 0) return ''
  const long = Math.round((short * 16) / 9 / 2) * 2
  return ratio === '9:16' ? `${short} × ${long}` : `${long} × ${short}`
}

/** Cadre d'une vidéo : celui de la génération une fois prête (le format a pu changer depuis), sinon `ratio`, celui choisi. */
export const videoRatio = (e, ratio) => (isReady(e) && e.run?.ratio ? e.run.ratio : ratio)

/**
 * Pourquoi le devis empêche de générer (puces, message sous le bouton). `limits` : ceux du serveur (plafond d'un épisode). `engine` :
 * le moteur (celui du devis par défaut), pour les durées permises et les mots (« images et voix » plutôt que « clips »).
 */
export function quoteErrorText(error, { kind = 'drama', quote = null, limits = null, engine = quote?.engine ?? 'clips' } = {}) {
  const w = episodeWords(kind)
  const stills = engine === STILLS
  switch (error) {
    case 'duration_not_allowed': return `Pour l’instant, ${w.a} se génère en ${allowedText(kind, allowedFor(kind, engine))}\u00a0: choisis l’une de ces durées.`
    case 'provider_unavailable': return 'Ce modèle n’est pas disponible pour l’instant\u00a0: choisis-en un autre.'
    case 'too_many_parts': return stills
      ? 'Trop d’images et de voix à générer à la fois\u00a0: choisis une durée plus courte.'
      : 'Trop de clips pour ce modèle\u00a0: choisis une durée plus courte ou un autre modèle.'
    case 'clip_too_expensive': return 'Un clip dépasserait le plafond d’une génération\u00a0: choisis une résolution plus basse ou un autre modèle.'
    case 'too_expensive': {
      const max = limits?.cost ?? EPISODE_LIMITS.cost
      const cost = Number.isFinite(quote?.cost) ? `${caurisWord(quote.cost)}, au-delà` : 'au-delà'
      return `${w.This} coûterait ${cost} du plafond de ${caurisWord(max)} par ${w.noun}\u00a0: choisis une résolution plus basse, une durée plus courte ou un autre modèle.`
    }
    case 'invalid_duration': return 'Ce modèle ne peut pas faire cette durée\u00a0: choisis-en un autre.'
    case 'unsupported_resolution': return 'Ce modèle ne fait pas cette résolution\u00a0: choisis-en une autre.'
    default: return `${w.This} ne peut pas être généré${w.e} avec ces réglages.`
  }
}

/* État d'une génération -------------------------------------------------------------------------------------------------- */

const count = (xs, status) => (xs ?? []).filter((x) => x.status === status).length

// Images et voix d'une génération « Images + voix off » (`images`, `voices` : { done, total } rendus par le serveur), sinon null.
const tally = (x) => (x && Number.isFinite(x.done) && Number.isFinite(x.total) ? x : null)

/** Libellé du bouton pendant l'assemblage : « Assemblage des clips… », « Assemblage de la vidéo… » (« Images + voix off »). */
export const assemblingLabel = (e) => (isStillsRun(e) ? 'Assemblage de la vidéo…' : 'Assemblage des clips…')

/**
 * Avancement court pour le bouton : « 2/7 clips », « 34/60 images » (« Images + voix off ») ; pendant l'assemblage, l'étape « 1/2 »
 * s'il y en a plusieurs, rien sinon (le libellé du bouton dit déjà « Assemblage des clips… »).
 */
export function progressShort(e) {
  if (e?.status === 'assembling') {
    const m = e.merges ?? []
    return m.length > 1 ? `${Math.min(count(m, 'done') + 1, m.length)}/${m.length}` : ''
  }
  const stills = isStillsRun(e)
  const images = stills ? tally(e.images) : null
  if (images) return `${images.done}/${images.total} image${images.total > 1 ? 's' : ''}`
  const p = e?.parts ?? []
  const unit = stills ? 'partie' : 'clip'
  return p.length ? `${count(p, 'done')}/${p.length} ${unit}${p.length > 1 ? 's' : ''}` : ''
}

/**
 * Où en est la génération, en une phrase courte (carte d'état des formats racontés, lib/tales.js) : « Images 34/60 · voix 8/10. »,
 * « Génération des clips : 2 sur 7 prêts. », l'assemblage ; vide hors génération. `progressText` y ajoute l'attente.
 */
export function progressHead(e) {
  if (isStillsRun(e) && RUNNING.includes(e.status)) {
    if (e.status === 'assembling') return 'Assemblage des images et de la voix off…'
    const images = tally(e.images)
    const voices = tally(e.voices)
    return images && voices ? `Images ${images.done}/${images.total} · voix ${voices.done}/${voices.total}.` : 'Génération des images et de la voix off.'
  }
  if (e?.status === 'busy') {
    const p = e.parts ?? []
    const done = count(p, 'done')
    return p.length > 1 ? `Génération des clips\u00a0: ${done} sur ${p.length} prêt${done > 1 ? 's' : ''}.` : 'Génération du clip en cours.'
  }
  if (e?.status === 'assembling') {
    const m = e.merges ?? []
    return m.length > 1 ? `Assemblage des clips (${Math.min(count(m, 'done') + 1, m.length)} sur ${m.length})…` : 'Assemblage des clips…'
  }
  return ''
}

/** Avancement en phrase (panneau, lecteur) ; vide hors génération. « Images 34/60 · voix 8/10. … » pour « Images + voix off ». */
export function progressText(e) {
  if (isStillsRun(e) && RUNNING.includes(e.status)) {
    if (e.status === 'assembling') return 'Assemblage des images et de la voix off…'
    return `${progressHead(e)} Compte quelques minutes\u00a0; tu peux quitter la page, la génération continue.`
  }
  if (e?.status === 'busy') {
    return `${progressHead(e)} Compte plusieurs minutes par clip\u00a0; tu peux quitter la page, la génération continue.`
  }
  if (e?.status === 'assembling') {
    const m = e.merges ?? []
    return m.length > 1 ? `Assemblage des clips (${Math.min(count(m, 'done') + 1, m.length)} sur ${m.length})…` : 'Assemblage des clips…'
  }
  return ''
}

/** « la partie 2 », « les parties 1 et 3 » : parties du script d'après les rangs des clips (0 = première). */
export function partsWord(parts) {
  const n = parts.map((i) => i + 1)
  return n.length > 1 ? `les parties ${n.slice(0, -1).join(', ')} et ${n.at(-1)}` : `la partie ${n[0]}`
}
/** Parties refusées par le modèle pour leur contenu (`resume.refused`, ou le refus d'une relance) : les modifier avant de relancer. */
export const refusedText = (parts) => `Modifie ${partsWord(parts)} du script : le modèle ${parts.length > 1 ? 'les a refusées' : 'l’a refusée'} pour son contenu, et la relance renverrait le même texte.`
const refusedOf = (e) => (Array.isArray(e?.resume?.refused) ? e.resume.refused.filter(Number.isInteger) : [])

const PART_FAILURE = { moderation: (part) => `\u00a0: refusé par le modèle pour son contenu (partie ${part + 1} du script)`, canceled: () => '\u00a0: annulé' }

/**
 * Échec d'une génération : ce qui n'a pas abouti, ce qui reste payé (clips réussis, gardés dans Créations) et remboursé, et ce que
 * coûterait la relance (seulement ce qui manque) ; un clip refusé pour son contenu : la partie du script à modifier d'abord.
 */
export function failureText(e) {
  if (isStillsRun(e)) return [stillsFailureWhat(e), ...moneyAndResume(e, 'les images et les voix réussies (gardées dans Créations)')].filter(Boolean).join(' ')
  return [clipsFailureWhat(e), ...moneyAndResume(e, 'les clips réussis (gardés dans Créations)')].filter(Boolean).join(' ')
}
/** Ce qui n'a pas abouti, en une phrase, sans l'argent ni la relance (carte d'échec des formats racontés, qui les montre à part). */
export const failureHead = (e) => (isStillsRun(e) ? stillsFailureWhat(e) : clipsFailureWhat(e))

function clipsFailureWhat(e) {
  const part = Number.isInteger(e?.failedPart) ? e.failedPart : null
  const clip = part != null ? `le clip ${part + 1}` : 'un clip'
  const why = part != null ? e.parts?.find((p) => p.index === part)?.failure : null
  const what = {
    part_failed: `${cap(clip)} n’a pas abouti${PART_FAILURE[why]?.(part) ?? ''}.`,
    merge_failed: 'L’assemblage des clips n’a pas abouti.',
    missing: `${cap(clip)} n’est plus dans ta bibliothèque.`,
    lost: `${cap(clip)} n’a pas pu partir.`,
    insufficient: 'Solde insuffisant pour assembler les clips.',
    unavailable: 'Ce modèle n’est plus disponible.',
    store_failed: 'La vidéo assemblée n’a pas pu être enregistrée dans ta bibliothèque.',
  }[e?.failure] ?? 'La génération n’a pas abouti.'
  return what
}

// Ce qui reste payé (`paid`, pour `what`) et remboursé, puis ce que coûterait la relance (seulement ce qui manque).
function moneyAndResume(e, what) {
  const money = []
  if (e?.paid > 0) money.push(`${caurisWord(e.paid)} payés pour ${what}`)
  if (e?.refunded > 0) money.push(`${caurisWord(e.refunded)} remboursés`)
  const refused = refusedOf(e)
  const resume = !Number.isFinite(e?.resume?.cost) ? ''
    : refused.length ? `${refusedText(refused)} Ensuite, relancer ne facturera que ce qui manque\u00a0: ${caurisWord(e.resume.cost)}.`
      : `Relancer ne facture que ce qui manque\u00a0: ${caurisWord(e.resume.cost)}.`
  return [money.length ? `${cap(money.join(', '))}.` : '', resume]
}

/**
 * Échec d'une vidéo « Images + voix off » : la voix d'une partie (`failedItem: 'voice'`), trop d'images d'une partie (`'images'` :
 * au-delà des images remplacées sans bruit par leur voisine), l'assemblage (`failureText` ajoute ce qui reste payé, remboursé, et la relance).
 */
function stillsFailureWhat(e) {
  const part = Number.isInteger(e?.failedPart) ? e.failedPart + 1 : null
  const of = part != null ? ` de la partie ${part}` : ''
  const why = part != null ? e.parts?.find((p) => p.index === part - 1)?.failure : null
  const item = e?.failedItem
  const failed = item === 'images' ? `Trop d’images${of} ont échoué.`
    : item === 'voice' ? (why === 'moderation' ? `La voix${of} a été refusée par le modèle pour son contenu.` : `La voix${of} n’a pas abouti.`)
      : `Une image ou la voix${of} n’a pas abouti.`
  const what = {
    part_failed: failed,
    merge_failed: 'L’assemblage des images et de la voix off n’a pas abouti.',
    // Sans partie : un fichier de l'assemblage (vidéo assemblée absente de R2, chronologie impossible).
    missing: part != null ? `La voix${of} est introuvable ou illisible.` : 'Un fichier de la vidéo est introuvable ou illisible.',
    lost: `Une image ou la voix${of} n’a pas pu partir.`,
    insufficient: 'Solde insuffisant pour assembler la vidéo.',
    unavailable: 'Ce modèle n’est plus disponible.',
    store_failed: 'La vidéo assemblée n’a pas pu être enregistrée dans ta bibliothèque.',
  }[e?.failure] ?? 'La génération n’a pas abouti.'
  return what
}

/** Images d'une vidéo prête remplacées par leur voisine (échouées, remboursées) : « 2 images remplacées… », null sinon. */
export function replacedText(e) {
  const n = isStillsRun(e) ? e.images?.replaced : 0
  if (!(Number.isInteger(n) && n > 0)) return null
  return n > 1
    ? `${n} images n’ont pas abouti\u00a0: remplacées par leur voisine et remboursées.`
    : '1 image n’a pas abouti\u00a0: remplacée par sa voisine et remboursée.'
}

/** Vidéo faite avant un changement du titre ou du résumé de l'épisode. */
export const STALE_TEXT = 'Le titre ou le résumé a changé depuis la génération\u00a0: régénère l’épisode pour suivre la nouvelle version.'
/**
 * Le même selon le `kind` (« régénère la vidéo » d'une série faceless). Formats racontés : l'idée ou le script (le serveur dit aussi
 * périmée une vidéo dont le script a changé depuis).
 */
export const staleText = (kind) => `${isNarrated(kind) ? 'L’idée ou le script' : 'Le titre ou le résumé'} a changé depuis la génération\u00a0: régénère ${episodeWords(kind).the} pour suivre la nouvelle version.`

/**
 * Épisodes de la grille et du sélecteur avec l'état de leur génération : en cours (« En cours », « Assemblage »), prêt (« Ancienne
 * version » si le titre ou le résumé a changé depuis : une mise en garde, `tone: 'stale'`, pas le vert de « Prêt »), en échec
 * (« Échec »). Les autres restent tels quels (écrit, à écrire).
 */
export function withRuns(items, byId) {
  return (items ?? []).map((it) => {
    const e = byId?.[it.id]
    if (!e || it.status === 'todo') return it
    if (isRunning(e)) return { ...it, status: 'busy', statusLabel: e.status === 'assembling' ? 'Assemblage' : 'En cours' }
    if (isReady(e)) return e.stale ? { ...it, status: 'ready', statusLabel: 'Ancienne version', tone: 'stale' } : { ...it, status: 'ready' }
    if (e.status === 'failed') return { ...it, status: 'failed', statusLabel: 'Échec' }
    return it
  })
}

/** Nombre d'unités générées (« Prête », « Ancienne version » comprise) parmi `items`, d'après `byId` (voir `withRuns`). */
export const readyCount = (items, byId) => withRuns(items, byId).filter((it) => it.status === 'ready').length

/* Action « Générer l'épisode N » ------------------------------------------------------------------------------------------ */

/**
 * L'action tangerine de l'étape Épisodes : { action, label, price, note, disabled, busy, why, short, fresh, expectedCost, confirm }.
 * - `action` : `generate` (première fois), `resume` (relance après un échec, mêmes réglages : seul ce qui manque, `resume.cost`),
 *   `regenerate` (vidéo prête : tout refaire), `none` (en cours, ou impossible : `why` dit pourquoi) ;
 * - `fresh` : tout l'épisode est refait (vidéo prête, ou échec avec d'autres réglages), à confirmer d'un second clic (`confirm`) ;
 * - `short` : solde trop court (lib/topups.js `shortfall` : ce qui manque et le pack conseillé), le bouton est éteint et « Recharger »
 *   s'affiche ;
 * - relance après un clip refusé pour son contenu (`resume.refused`) : éteinte, `why` pointe la partie du script à modifier, tant que
 *   le script du champ est celui que le serveur a relu (`episode.script`).
 * - `writing` : l'IA réécrit le script de cet épisode (lib/useEpisodes.js `writing`) : éteinte, pour ne pas payer l'ancien script.
 * `ratio` : le cadre de la production ; `confirming` : premier clic fait ; `kind` et `limits` (plafonds du serveur, `view.limits`) :
 * pour que le message d'un devis refusé cite les bonnes durées et le bon plafond, et l'unité des libellés (« Générer la vidéo N »
 * d'une série faceless). Une durée qui ne se génère pas encore n'affiche pas de prix.
 */
export function episodeCta({ n, kind = 'drama', limits = null, available = true, episode = null, quote = null, choice = null, ratio = null, script = '', balance = null, confirming = false, writing = false, voice = null, loaded = true, loadFailed = false }) {
  const w = episodeWords(kind)
  const gen = `Générer ${w.the} ${n}`
  if (!available) return { action: 'none', label: gen, price: null, note: SOON, disabled: true, why: noApiText(kind) }
  // Épisodes pas encore lus : ni son état (en cours ? prêt ?) ni son script enregistré ne sont connus, rien ne se lance.
  if (!loaded) return { action: 'none', label: gen, price: null, disabled: true, why: loadFailed ? EPISODES_LOAD_FAILED_TEXT : EPISODES_LOADING_TEXT }
  if (isRunning(episode)) {
    return { action: 'none', label: episode.status === 'assembling' ? assemblingLabel(episode) : `Génération ${w.of} ${n}…`, price: null, note: progressShort(episode), busy: true }
  }
  if (!quote || !choice?.model) return { action: 'none', label: gen, price: null, disabled: true, why: 'Calcul du prix…' }
  const run = episode?.run
  // Mêmes réglages : même modèle (`stills:Brian` est le choix `stills`), et pour « Images + voix off », même voix (`voice` : celle du
  // narrateur, Brian par défaut) ; une autre voix refait toute la vidéo.
  const sameModel = Boolean(run) && runModelId(run.model) === choice.model.id && (engineOf(choice.model) !== STILLS || runVoice(run) === stillsVoice(voice))
  const same = sameModel && run.resolution === choice.resolution && run.seconds === quote.seconds && (!ratio || run.ratio === ratio)
  let action = 'generate'
  let label = gen
  let price = quote.cost
  let fresh = false
  if (episode?.status === 'failed' && same && Number.isFinite(episode.resume?.cost)) {
    action = 'resume'
    label = `Relancer ${w.the} ${n}`
    price = episode.resume.cost
  } else if (isReady(episode)) {
    action = 'regenerate'
    label = `Régénérer ${w.the} ${n}`
    fresh = true
  } else if (episode?.run && ['failed', 'ready'].includes(episode.status)) {
    fresh = true // échec avec d'autres réglages (ou prête sans vidéo lisible) : tout est refait
  }
  const off = (why, extra = {}) => ({ action: 'none', label, price: Number.isFinite(price) ? price : null, disabled: true, why, ...extra })
  if (writing) return off(SCRIPT_BUSY_TEXT)
  if (!quote.ok) return off(quoteErrorText(quote.error, { kind, quote, limits }), quote.error === 'duration_not_allowed' ? { price: null } : {})
  if (!String(script ?? '').trim()) return off(EMPTY_SCRIPT_TEXT)
  // Relance après un clip refusé pour son contenu : éteinte tant que le script est celui que le serveur a relu (le serveur refuserait).
  const refused = action === 'resume' ? refusedOf(episode) : []
  if (refused.length && String(script ?? '') === String(episode.script ?? '')) return off(refusedText(refused))
  const short = shortfall(balance, price)
  if (short) return off(`Solde insuffisant\u00a0: il manque ${caurisWord(short.missing)}.`, { short })
  if (fresh && confirming) label = action === 'regenerate' ? `Confirmer\u00a0: régénérer ${w.the} ${n}` : `Confirmer\u00a0: refaire ${w.the} ${n}`
  return { action, label, price, disabled: false, fresh, expectedCost: price, confirm: fresh }
}

/**
 * L'action de l'étape Montage : l'assemblage des clips EST le montage (fait à la génération). Vidéo prête : la télécharger
 * (`download`) ; en cours : occupée ; sinon : aller la générer (`units`, étape Épisodes ; onglet Script d'un format raconté). `kind` : l'unité des libellés.
 */
export function montageCta({ n, available = true, episode = null, kind = 'drama' }) {
  const w = episodeWords(kind)
  if (!available) return { action: 'none', label: `Monter ${w.the} ${n}`, price: null, note: SOON, disabled: true, why: noApiText(kind) }
  if (isReady(episode)) return { action: 'download', label: `Télécharger ${w.the} ${n}`, price: null, note: 'Assemblé' }
  if (isRunning(episode)) return { action: 'none', label: episode.status === 'assembling' ? assemblingLabel(episode) : `Génération ${w.of} ${n}…`, price: null, note: progressShort(episode), busy: true }
  return { action: 'units', label: `Générer ${w.the} ${n} d’abord`, price: null, note: w.step }
}

/** Épisode du sélecteur pas encore écrit (au-delà de la saison) : ni script ni génération. */
export const NOT_WRITTEN_TEXT = 'Épisode pas encore écrit\u00a0: écris la suite de la saison, puis son script.'
// Ce qu'il faut faire pour écrire un épisode manquant. Podcast : l'écriture refait toute la saison, pas une « suite » seule, donc
// « réécris la saison » dès qu'une partie est écrite (`written` : épisodes déjà écrits). Vidéo faceless et conte : ils s'écrivent un
// par un, de leur idée (onglet Idée) à leur script (onglet Script).
const WHOLE = { podcast: ' (toute la saison est réécrite)' }
const todoAction = (kind, w, written) => (Object.hasOwn(WHOLE, kind) && written > 0 ? `réécris ${w.suite}` : `écris ${w.suite}`)
const todoNote = (kind, written) => (Object.hasOwn(WHOLE, kind) && written > 0 ? WHOLE[kind] : '')

/**
 * Le même selon le `kind`. Podcast : « écris la saison », « réécris la saison (toute la saison est réécrite) » si `written` épisodes
 * le sont déjà. Conte : « Épisode pas encore écrit : donne-lui une idée dans l’onglet Idée, puis son script. »
 */
export const notWrittenText = (kind, written = 0) => {
  if (kind === 'faceless') return 'Vidéo pas encore faite\u00a0: décris-la dans le panneau, puis génère-la.' // un seul écran, sans onglets
  const w = episodeWords(kind)
  if (isNarrated(kind)) return `${w.Cap} pas encore ${w.written}\u00a0: donne-lui une idée dans ${w.where}, puis son script.`
  return `${w.Cap} pas encore ${w.written}\u00a0: ${todoAction(kind, w, written)}${todoNote(kind, written)}, puis son script.`
}

/**
 * À l'étape Épisodes, un épisode pas encore écrit : où l'écrire (`summary` : l'idée, s'il y en a une ; `written` : épisodes
 * déjà écrits, pour le podcast qui se réécrit en entier). Vidéo faceless, conte : avec une idée, il ne manque que le script
 * (« … : écris son script dans l’onglet Script. ») ; sans idée, l'idée d'abord. Podcast, en phrases comme la maquette :
 * « Épisode pas encore écrit. Écris la saison dans l’onglet Émission, puis son script ici. » (le script s'écrit ici, pas avec la saison).
 */
export function episodeTodoText(kind, summary = '', written = 0) {
  const w = episodeWords(kind)
  const idea = String(summary ?? '').trim()
  if (kind === 'faceless') return notWrittenText(kind)
  if (kind === 'podcast') {
    const act = todoAction(kind, w, written)
    return `${w.Cap} pas encore ${w.written}.${idea ? ` Idée\u00a0: ${/[.!?…»]$/.test(idea) ? idea : `${idea}.`}` : ''} ${act[0].toUpperCase()}${act.slice(1)} dans ${w.where}${todoNote(kind, written)}, puis son script ici.`
  }
  if (isNarrated(kind)) return idea ? `${w.Cap} pas encore ${w.written} (idée\u00a0: ${idea})\u00a0: écris son script dans l’onglet Script.` : notWrittenText(kind)
  return `${w.Cap} pas encore ${w.written}${idea ? ` (idée\u00a0: ${idea})` : ''}\u00a0: ${todoAction(kind, w, written)} dans ${w.where}${todoNote(kind, written)}, puis son script ici.`
}

/** Durée d'une vidéo : « 45 s », « 5 min ». */
export const secsText = (s) => (s >= 120 ? `${Math.round(s / 60)}\u00a0min` : `${s}\u00a0s`)

/**
 * Durée réelle d'un épisode généré, à droite de « Épisode à monter » (comme les maquettes) : en secondes pour la série (« 48 s »), en
 * minutes et secondes pour le podcast et la vidéo faceless (« 5 min 12 », « 8 min », « 45 s » sous la minute). '' sans durée.
 */
export function runDuration(seconds, kind = 'drama') {
  const s = Math.round(Number(seconds))
  if (!Number.isFinite(s) || s <= 0) return ''
  if (kind === 'drama' || s < 60) return `${s}\u00a0s`
  const rest = s % 60
  return `${Math.floor(s / 60)}\u00a0min${rest ? `\u00a0${String(rest).padStart(2, '0')}` : ''}`
}

/**
 * Méta du lecteur pour un épisode généré : « 720p · 60 s · prêt », « Génération · 1/2 clips », « Génération en échec » ; `fallback`
 * (texte de l'épisode écrit, pas encore généré) sinon. `kind` : l'accord (« 480p · 8 min · prête » d'une vidéo faceless).
 * `by` : le nom du modèle qui l'a généré (voir `runModelName`) ; donné, la méta suit la maquette de la série, sans la résolution :
 * « 48 s · prêt · généré avec Happy Wan ». Podcast, comme sa maquette : la durée réelle (`runDuration`) puis l'état, et `voices` (le
 * nombre d'animateurs, à ne donner que si le modèle a fait le son, voir `runSound`) : « 5 min 12 · prêt · 2 voix ».
 */
export function stageMeta(e, fallback = '', kind = 'drama', { by = null, voices = null } = {}) {
  if (isReady(e)) {
    const state = e.stale ? (isNarrated(kind) ? 'à régénérer' : 'ancienne version') : episodeWords(kind).ready
    if (kind === 'podcast') return [runDuration(e.run?.seconds, kind) || e.run?.resolution, state, voices > 0 ? `${voices}\u00a0voix` : null].filter(Boolean).join(' · ')
    const secs = e.run?.seconds ? secsText(e.run.seconds) : null
    if (by) return [secs, state, `généré${episodeWords(kind).e} avec ${by}`].filter(Boolean).join(' · ')
    return [e.run?.resolution, secs, state].filter(Boolean).join(' · ')
  }
  if (isRunning(e)) return e.status === 'assembling' ? assemblingLabel(e).replace(/…$/, '') : ['Génération', progressShort(e)].filter(Boolean).join(' · ')
  if (e?.status === 'failed') return 'Génération en échec'
  return fallback
}

/**
 * Chapitres montrés sous la scène : avec une vidéo prête, seulement ceux qui commencent avant sa fin (le déroulé par défaut peut
 * dépasser la durée réelle de l'épisode) ; `seconds` absent : tous.
 */
export function chaptersWithin(items, seconds = null) {
  const list = items ?? []
  if (!Number.isFinite(seconds) || seconds <= 0) return list
  return list.filter((c) => typeof c.t !== 'number' || c.t < seconds)
}

/** Options du montage pas encore faites (pas de ffmpeg) : marquées « bientôt », sauf celles qui ont déjà leur précision. */
export const soonItems = (items) => (items ?? []).map((x) => ({ ...x, hint: x.hint ?? SOON }))

/**
 * Exports avec la taille réelle de la vidéo générée (« 720 × 1280 » en 720p 9:16) à la place des 1080p annoncés ; ceux qui ne sont pas
 * la vidéo elle-même (extraits, audio seul, une image `still` comme la miniature, qui garde sa taille) sont « bientôt ».
 */
export function realExports(items, { resolution, ratio }) {
  // Résolution d'images (« 1K », « 2K », vidéo « Images + voix off ») : la taille exacte n'est pas connue d'avance, la résolution seule.
  const size = videoSize(resolution, ratio) || (/^\d+K$/i.test(String(resolution ?? '')) ? String(resolution) : '')
  return (items ?? []).map((x) => (!x.still && /\d\s*×\s*\d/.test(x.meta ?? '') ? { ...x, meta: size || x.meta } : { ...x, hint: x.hint ?? SOON }))
}

/**
 * Mise en garde du premier clic d'une génération qui refait tout l'épisode (toute la vidéo d'une série faceless). `stills` : l'essai
 * précédent était « Images + voix off » (ce qui reste payé : ses images et ses voix, pas des clips).
 */
export function confirmText(cta, n, kind = 'drama', { stills = false } = {}) {
  const w = episodeWords(kind)
  const price = caurisWord(cta.price)
  const kept = stills ? 'les images et les voix déjà payées restent' : 'les clips déjà payés restent'
  return cta.action === 'regenerate'
    ? `La vidéo actuelle reste dans Créations. Clique encore pour régénérer ${w.the} ${n} (${price}).`
    : `Réglages différents de l’essai précédent\u00a0: ${w.all} ${n} sera refait${w.e} (${price})\u00a0; ${kept} dans Créations. Clique encore pour confirmer.`
}

/** « Recharger · dès 5 000 FCFA » : le lien du solde trop court (pack conseillé). */
export const rechargeLabel = (short) => `Recharger · dès ${fcfa(short.pack.fcfa)}`

/**
 * Annonce du lancement : ce qui a été débité, où arrivera la vidéo (`engine` : « quelques minutes » pour « Images + voix off »).
 * Formats racontés : le lancement ouvre le Résultat, dont la carte dit déjà l'attente ; l'annonce s'en tient au débit, sur une ligne.
 */
export function launchedText({ mode, cost, n, kind = 'drama', engine = 'clips' }) {
  const paid = Number.isFinite(cost) && cost > 0 ? ` ${cap(caurisWord(cost))} débités${mode === 'resume' ? ' (seulement ce qui manquait)' : ''}.` : ''
  const head = `${mode === 'resume' ? 'Relance' : 'Génération'} ${episodeWords(kind).of} ${n} lancée.${paid}`
  if (isNarrated(kind)) return head
  const wait = engine === STILLS ? 'Compte quelques minutes' : 'Compte plusieurs minutes par clip'
  return `${head} ${wait}\u00a0; la vidéo arrivera ici et dans Mes générations.`
}

/**
 * Annonce de la fin d'une génération suivie (prête, ou en échec). Formats racontés : l'échec tient en une ligne, le détail (ce qui
 * a échoué, ce qui est gardé, payé et remboursé) est sur la carte du Résultat de ce conte.
 */
export function settledText(e, n, kind = 'drama') {
  const w = episodeWords(kind)
  if (isReady(e)) return `${w.Cap} ${n} ${w.ready}\u00a0: ${w.he} est dans le lecteur et dans Mes générations.`
  if (e?.status === 'failed') return isNarrated(kind) ? `${w.The} ${n} n’a pas abouti.` : `${w.The} ${n} n’a pas abouti. ${failureText(e)}`
  return ''
}

/* Messages d'échec ---------------------------------------------------------------------------------------------------------- */

// Code d'un échec : une chaîne, ou l'ApiError (code de son corps ; 401 : session absente ou expirée, réseau coupé : `unreachable`).
const codeOf = (err) => {
  if (typeof err === 'string') return err
  if (err?.status === 401) return 'unavailable'
  return err?.body?.error ?? (err?.status === 0 ? 'unreachable' : err?.message)
}
const bodyOf = (err) => (typeof err === 'string' ? {} : err?.body ?? {})

const COMMON = {
  unreachable: 'Impossible de joindre le studio. Vérifie ta connexion, puis réessaie.',
  unavailable: NO_API_TEXT,
  account_blocked: 'Ton compte est suspendu. Contacte le support.',
  not_found: 'Cette production n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  changed_elsewhere: 'Cette vidéo vient d’être modifiée sur un autre appareil. Vérifie-la, puis réessaie.',
  not_saved: 'Cette production n’est pas encore enregistrée. Vérifie ta connexion, puis réessaie.',
  episode_not_found: 'Cet épisode n’est pas encore enregistré. Attends un instant, puis réessaie.',
  not_generable: 'Cette production ne se génère pas en épisodes.',
}

/**
 * Message d'un refus du lancement (POST /productions/:id/episodes/:ep), avec les bornes du corps (`max`, `missing`, `cost`, `parts`,
 * `part`…). Rien n'est débité dans tous ces cas ; réseau coupé : la même demande, renvoyée, ne sera pas facturée deux fois.
 */
export function episodeErrorText(err, { kind = 'drama' } = {}) {
  const code = codeOf(err)
  const b = bodyOf(err)
  const none = ' Rien n’a été facturé.'
  const w = episodeWords(kind)
  switch (code) {
    case 'unreachable': return `${COMMON.unreachable} La même demande ne sera pas facturée deux fois.`
    case 'unavailable': return noApiText(kind)
    case 'running': return `Une génération de ${w.this} est déjà en cours.`
    case 'unknown_model': return 'Ce modèle n’est plus proposé\u00a0: choisis-en un autre.'
    case 'provider_unavailable': return `Ce modèle n’est pas disponible pour l’instant\u00a0: choisis-en un autre.${none}`
    case 'unsupported_resolution': return 'Ce modèle ne fait pas cette résolution\u00a0: choisis-en une autre.'
    case 'unsupported_ratio': return 'Ce modèle ne fait pas ce cadre\u00a0: choisis-en un autre.'
    case 'duration_not_allowed': return quoteErrorText('duration_not_allowed', { kind })
    case 'storage_unavailable': return `Le stockage des vidéos est indisponible. Réessaie plus tard.${none}`
    case 'too_many_parts': return quoteErrorText('too_many_parts')
    case 'too_expensive': return quoteErrorText('too_expensive', { kind, quote: { cost: b.cost }, limits: { cost: b.max } })
    case 'clip_too_expensive': return quoteErrorText('clip_too_expensive')
    case 'empty_script': return EMPTY_SCRIPT_TEXT
    case 'script_too_short': return Number.isFinite(b.parts)
      ? `Le script est trop court pour ${b.parts} clip${b.parts > 1 ? 's' : ''}\u00a0: écris au moins une phrase par partie.`
      : 'Le script est trop court pour ces clips\u00a0: écris au moins une phrase par partie.'
    case 'script_too_long': return Number.isFinite(b.part)
      ? `La partie ${b.part + 1} du script est trop longue pour ce modèle${Number.isFinite(b.max) ? ` (${b.max} caractères au plus, contexte compris)` : ''}\u00a0: raccourcis-la ou choisis un autre modèle.`
      : `Le script dépasse ${Number.isFinite(b.max) ? `${b.max} caractères` : 'la longueur permise'}\u00a0: raccourcis-le.`
    case 'moderation': return `Le script a été refusé par la modération. Reformule-le, puis réessaie.${none}`
    case 'part_refused': {
      const parts = Array.isArray(b.parts) && b.parts.every(Number.isInteger) && b.parts.length ? b.parts : Number.isInteger(b.part) ? [b.part] : null
      return parts ? `${refusedText(parts)}${none}` : `Une partie du script a été refusée par le modèle pour son contenu\u00a0: modifie-la, puis relance.${none}`
    }
    case 'references_unsupported': return `Ce modèle ne prend pas ces fichiers\u00a0: retire-les ou choisis un autre modèle.${none}`
    case 'too_many_references': return `Trop de fichiers pour ce modèle${Number.isFinite(b.max) ? ` (${b.max} au plus)` : ''}\u00a0: retires-en.${none}`
    case 'invalid_references': return `Un de tes fichiers n’est pas bien arrivé. Réessaie.${none}`
    case 'already_ready': return `${w.This} est déjà ${w.ready}.`
    case 'episode_not_found': return `${w.This} n’est pas encore enregistré${w.e}. Attends un instant, puis réessaie.`
    case 'run_mismatch': return 'Les réglages ont changé depuis l’essai précédent\u00a0: clique encore pour tout refaire.'
    case 'price_changed': return Number.isFinite(b.cost)
      ? `Le prix a changé\u00a0: ${caurisWord(b.cost)}. Vérifie, puis clique de nouveau.${none}`
      : `Le prix a changé. Vérifie, puis clique de nouveau.${none}`
    case 'insufficient': return Number.isFinite(b.missing) ? `Solde insuffisant\u00a0: il manque ${caurisWord(b.missing)}.${none}` : `Solde insuffisant.${none}`
    case 'too_many_active': return `Trop de clips d’épisode en cours sur ton compte${Number.isFinite(b.max) ? ` (${b.max} au plus)` : ''}\u00a0: attends la fin d’une génération, puis réessaie.${none}`
    case 'invalid_request_id': return 'La demande n’a pas pu partir. Réessaie.'
    // « Images + voix off » : la narration de chaque partie est lue en un seul appel, et le prix compte un bloc de 1 000 caractères.
    case 'part_too_long': return Number.isInteger(b.part)
      ? `La voix off de la partie ${b.part + 1} est trop longue${Number.isFinite(b.max) ? ` (${b.max} caractères au plus, lignes d’images non comprises)` : ''}\u00a0: raccourcis-la, environ 800 caractères par partie.${none}`
      : `Une partie du script a une voix off trop longue\u00a0: raccourcis-la, environ 800 caractères par partie.${none}`
    case 'part_empty': return Number.isInteger(b.part)
      ? `La partie ${b.part + 1} du script n’a pas de voix off\u00a0: écris au moins une phrase («\u00a0Narrateur\u00a0: …\u00a0»).${none}`
      : `Une partie du script n’a pas de voix off\u00a0: écris au moins une phrase par partie.${none}`
    case 'unknown_voice': return `Cette voix n’est plus proposée\u00a0: choisis-en une autre ${isNarrated(kind) ? 'dans les Réglages' : 'à l’étape Style'}.${none}`
    default: return (Object.hasOwn(COMMON, code) ? COMMON[code] : null) ?? `La génération n’a pas pu partir. Réessaie dans un instant.${none}`
  }
}

/**
 * Message d'un échec du script : écriture par l'IA (POST …/script, ou l'erreur d'une écriture suivie, lib/aiWrites.js `writeError`) ou
 * enregistrement (PUT …/script).
 */
export function scriptErrorText(err, { kind = 'drama' } = {}) {
  const code = codeOf(err)
  const b = bodyOf(err)
  const w = episodeWords(kind)
  switch (code) {
    case 'episode_not_found': return `${w.This} n’est pas encore enregistré${w.e}. Attends un instant, puis réessaie.`
    case 'episode_empty': return isNarrated(kind)
      ? `${w.This} n’a pas encore d’idée. Écris quelques mots dans ${w.where}, puis réessaie.`
      : `Donne d’abord un titre ou un résumé à ${w.this} (« Modifier le titre et le résumé »).`
    case 'duration_not_allowed': return quoteErrorText('duration_not_allowed', { kind })
    case 'moderation': return kind === 'faceless'
      ? 'L’IA ne peut pas écrire ce script. Reformule l’idée, le concept ou le déroulé, puis réessaie.'
      : kind === 'conte' ? 'L’IA ne peut pas écrire ce script. Reformule l’idée, le concept ou le déroulé, puis réessaie.'
        : `L’IA ne peut pas écrire ce script. Reformule le titre, le résumé ou ${kind === 'podcast' ? 'le concept de l’émission' : 'la Bible'}, puis réessaie.`
    case 'refused': return b.reason ? `L’IA refuse d’écrire ce script\u00a0: ${b.reason}` : `L’IA refuse d’écrire ce script. Reformule ${w.the}, puis réessaie.`
    case 'daily_limit': if (kind === 'faceless') return `Limite du jour atteinte${Number.isFinite(b.max) ? `\u00a0: ${b.max} script${b.max > 1 ? 's' : ''} écrit${b.max > 1 ? 's' : ''} par l’IA` : ''}. Reviens demain.`
      return Number.isFinite(b.max)
      ? `Limite du jour atteinte\u00a0: ${b.max} script${b.max > 1 ? 's' : ''} écrit${b.max > 1 ? 's' : ''} par l’IA. Reviens demain, ou écris-le toi-même.`
      : 'Limite du jour atteinte. Reviens demain, ou écris le script toi-même.'
    case 'daily_failures': return `Trop d’écritures ont échoué aujourd’hui. Reviens demain${kind === 'faceless' ? '' : ', ou écris le script toi-même'}.`
    case 'busy': return 'Une autre écriture est en cours. Réessaie dans un instant.'
    case 'script_too_long': return `Le script dépasse ${Number.isFinite(b.max) ? `${b.max} caractères` : 'la longueur permise'}\u00a0: raccourcis-le.`
    case 'unavailable': return 'L’écriture et l’enregistrement du script demandent d’être connecté au studio.'
    case 'not_loaded': return 'Le script enregistré n’est pas encore chargé. Attends un instant, puis réessaie.'
    case 'provider': return 'L’écriture du script n’a pas abouti. Réessaie dans un instant.'
    // La page a cessé d'attendre une écriture qui continue côté serveur (lib/aiWrites.js) : le script enregistré arrivera par la lecture des épisodes.
    case 'write_pending': return kind === 'faceless' ? 'La préparation prend plus de temps que prévu. Elle continue\u00a0: ta vidéo apparaîtra ici.' : 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: le script apparaîtra ici dès qu’il sera prêt.'
    default: return (Object.hasOwn(COMMON, code) ? COMMON[code] : null) ?? 'L’écriture du script n’a pas abouti. Réessaie dans un instant.'
  }
}

/**
 * Message d'un échec de « Proposer une idée avec l'IA » (POST /productions/:id/idea, formats racontés) : une ligne, rien n'est facturé
 * (la proposition est gratuite, sous son propre quota du jour).
 */
export function ideaErrorText(err) {
  const code = codeOf(err)
  const b = bodyOf(err)
  switch (code) {
    case 'daily_limit': return Number.isFinite(b.max)
      ? `Limite du jour atteinte\u00a0: ${b.max} idée${b.max > 1 ? 's' : ''} proposée${b.max > 1 ? 's' : ''} par l’IA. Reviens demain, ou écris la tienne.`
      : 'Limite du jour atteinte. Reviens demain, ou écris ton idée toi-même.'
    case 'daily_failures': return 'Trop de propositions ont échoué aujourd’hui. Reviens demain, ou écris ton idée toi-même.'
    case 'busy': return 'Une autre écriture est en cours. Réessaie dans un instant.'
    case 'moderation': return 'L’IA ne peut pas proposer d’idée ici. Reformule le concept dans les Réglages, puis réessaie.'
    case 'unavailable': return 'Les idées de l’IA demandent d’être connecté au studio.'
    default: return (Object.hasOwn(COMMON, code) ? COMMON[code] : null) ?? 'La proposition n’a pas abouti. Réessaie dans un instant.'
  }
}

/** Annonce du script écrit par l'IA (`remaining` : écritures restantes du jour). */
export function scriptWrittenText(remaining) {
  const done = 'Script écrit par l’IA\u00a0: relis-le et modifie-le si besoin.'
  if (!Number.isFinite(remaining)) return done
  if (remaining <= 0) return `${done} Plus d’écriture possible aujourd’hui.`
  return `${done} Encore ${remaining} écriture${remaining > 1 ? 's' : ''} aujourd’hui.`
}
export const SCRIPT_REWRITE_TEXT = 'Le script actuel sera remplacé. Clique encore pour confirmer.'
export const SCRIPT_WRITING_TEXT = 'Écriture du script… une trentaine de secondes.'
/** Le même selon le moteur : un script « Images + voix off » est plus long (jusqu'à 10 min de voix off). */
export const scriptWritingText = (engine = 'clips') => (engine === STILLS ? 'Écriture du script… une à deux minutes.' : SCRIPT_WRITING_TEXT)

/** État de l'enregistrement du script, en mots (à côté du champ). */
export function scriptStateText(state) {
  return { pending: 'Modifié', saving: 'Enregistrement…', saved: 'Enregistré', error: 'Non enregistré' }[state] ?? ''
}

/* Divers -------------------------------------------------------------------------------------------------------------------- */

/**
 * La vidéo prête au format d'un fichier de Ma bibliothèque (téléchargement, partage) : l'asset que le serveur a créé pour la dernière
 * génération (`<jobId>:0`), avec son adresse dans R2. null sans vidéo.
 */
export function videoAsset(e, name) {
  if (!isReady(e)) return null
  const id = e.video.jobId ? `${e.video.jobId}:0` : `episode-${e.id}`
  return {
    id, remoteId: e.video.jobId ? id : null, kind: 'video', source: 'generated', name, url: e.video.url, contentType: 'video/mp4',
    createdAt: e.updatedAt ?? Date.now(), starred: false, origin: null, secs: e.run?.seconds ?? null,
  }
}

/**
 * Identifiants de demande du lancement (idempotence côté API, 8 à 80 caractères `[A-Za-z0-9_.-]`) : le même pour les mêmes réglages
 * tant que le lancement n'a pas été accepté (réseau coupé, solde trop court puis recharge : la demande renvoyée n'est pas facturée deux
 * fois), un nouveau après un lancement accepté ou d'autres réglages. `newId` : fabrique (tests).
 */
export function requestIds(newId = randomRequestId) {
  let last = null
  return {
    take(params) {
      const key = JSON.stringify(params)
      if (last?.key !== key) last = { key, id: newId() }
      return last.id
    },
    settle() { last = null },
  }
}

export function randomRequestId() {
  const c = globalThis.crypto
  if (c?.randomUUID) return `ep-${c.randomUUID()}`
  // randomUUID n'existe que sur une page sûre (https, localhost) : sinon 16 octets au hasard.
  const b = new Uint8Array(16)
  if (c?.getRandomValues) c.getRandomValues(b)
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256)
  return `ep-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`
}

/** Champs du script d'un épisode rendus par les routes du script (sans l'état de la génération, qu'elles ne relisent pas). */
export const scriptFields = (e) => ({ script: e?.script ?? '', scriptAt: e?.scriptAt ?? null, updatedAt: e?.updatedAt ?? null })

/**
 * Les mêmes champs, pour une route du script d'un format raconté (`isNarrated`) : sa réponse dit aussi si la vidéo prête est devenue
 * périmée (`stale` suit le script, pour ces formats) ; l'état « À régénérer » n'attend pas la relecture suivante. Ailleurs : les
 * champs du script seuls, comme avant.
 */
export const savedFields = (e, kind) => (isNarrated(kind) && typeof e?.stale === 'boolean' ? { ...scriptFields(e), stale: e.stale } : scriptFields(e))

/**
 * Épisode d'une lecture partie avant un changement du script ici (`was` : l'épisode à l'écran, `e` : celui de la lecture) : les champs
 * du script restent ceux de l'écran (la lecture rend l'ancien). Ce que leur enregistrement a dit de la vidéo (`stale`, formats
 * racontés) ne reste que si cet enregistrement est arrivé ici après la lecture (script de l'écran plus récent que celui de la lecture,
 * `scriptAt`) et pour la même exécution ; une frappe sans enregistrement (annulée avant l'envoi) ne suffit pas, et une génération lancée
 * entre-temps a sa propre empreinte : la lecture décide alors.
 */
export const keepAcrossRead = (was, e, kind) => ({
  ...e,
  ...((was?.run?.id ?? null) === (e?.run?.id ?? null) && Number(was?.scriptAt ?? 0) > Number(e?.scriptAt ?? 0) ? savedFields(was, kind) : scriptFields(was)),
})

/** Liste d'épisodes de l'API → { id: épisode }. */
export const byId = (episodes) => Object.fromEntries((Array.isArray(episodes) ? episodes : []).filter((e) => e?.id).map((e) => [e.id, e]))

