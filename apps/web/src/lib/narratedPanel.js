/**
 * Règles du panneau d'un projet vidéo : vidéo faceless, animation, podcast ou série (components/project/NarratedPanel.jsx). Un seul
 * écran, dans l'ordre Modèle, « Décris ta vidéo », fichiers (ou personnages, animateurs), « Générer la vidéo ». `kind` : 'faceless',
 * 'conte', 'podcast' ou 'drama' (durées, prix et textes en dépendent). Sans React ni DOM (testé sous `node --test`, test/narratedPanel.test.js). Les prix sont ceux
 * de lib/episodeRun.js (`episodeQuote`) ; ce que prend chaque modèle vient du catalogue (`fileCaps`, `sortFiles`).
 */
import {
  EPISODE_FILES_MAX, EPISODE_LIMITS, PODCAST_SEQUENCES, clipSeconds, episodePlan, episodeSeconds, fileCaps, isDirect, isNarrated, ownBrief, readBrief, scriptBrief, sequenceSeconds, sequencesOf, sortFiles,
} from '@studio/catalog/episodes'
import { stillsQuote } from '@studio/catalog/stills'
import { BRIEF_CHARS } from '@studio/catalog/text'
import { isPending } from './aiWrites.js'
import { ApiError } from './api.js'
import {
  REFUSED_ASK_TEXT, STILLS, cauris, caurisWord, engineOf, episodeErrorText, episodeQuote, isReady, isRunning, isStillsRun, nativeSound, resolutionLabel, runDuration, runModelId, runSequences, scriptErrorText,
} from './episodeRun.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`
const orList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ou ${names.at(-1)}`)

/* Durée, en secondes : un clip de 45 s au plus, ou plusieurs minutes pour « Images + voix off ». Les deux choix sont gardés à part. */
/** Durée de la vidéo avec ce modèle : celle choisie, ramenée à la plus longue qu'il fait (episodeSeconds) ; podcast : autant de fois que de séquences. */
export const secondsOf = (kind, data, model) => episodeSeconds(kind, data, model?.id)
/** Durée d'un clip : la valeur du réglage « Durée ». Podcast : celle d'une séquence. */
export const clipOf = (kind, data, model) => secondsOf(kind, data, model) / sequencesOf(kind, data)
const patchFormat = (data, patch) => (Object.entries(patch).every(([k, v]) => data.format[k] === v) ? data : { ...data, format: { ...data.format, ...patch } })
/** Les données avec cette durée, choisie pour ce modèle (les mêmes données si rien ne change). */
export const withDuration = (data, seconds, model) => patchFormat(data, engineOf(model) === STILLS ? { minutes: seconds / 60 } : { seconds })
/** « 30 s », « 3 min ». */
export const durationText = (seconds) => runDuration(seconds, 'podcast')
/** « 45 s », ou « 4 × 45 s » pour un podcast en plusieurs séquences. */
export const lengthText = (kind, data, model) => (sequencesOf(kind, data) > 1 ? `${sequencesOf(kind, data)}\u00a0×\u00a0${durationText(clipOf(kind, data, model))}` : durationText(secondsOf(kind, data, model)))

/**
 * Les données avec le format d'une vidéo déjà lancée : sa durée et son cadre (les mêmes données si rien ne change). Un clip fait à la
 * durée que son modèle donne au choix actuel (45 s choisies, 30 s faites) laisse ce choix tel quel : il revient avec un autre modèle.
 * Podcast : ses séquences aussi.
 */
export function withRun(kind, data, run) {
  const { model, seconds, ratio } = run ?? {}
  const n = kind === 'podcast' ? runSequences(run) : 1
  const clip = seconds && clipSeconds(seconds / n, kind)
  return patchFormat(data, {
    ...(!seconds ? {} : isStillsRun({ run }) ? { minutes: seconds / 60 } : sequenceSeconds(kind, data, model) === clip ? {} : { seconds: clip }), ...(seconds && kind === 'podcast' ? { sequences: n } : {}), ...(['16:9', '9:16', ...(kind === 'pub' ? ['1:1'] : [])].includes(ratio) ? { ratio } : {}),
  })
}

/* Modèle, durée, qualité ---------------------------------------------------------------------------------------------------- */

/**
 * Prix d'une vidéo avec ce modèle et cette qualité, pour la durée qu'il ferait (episodeQuote). `photos` : photos jointes utilisées par « Images + voix
 * off » ; chacune prend la place d'une image, qui n'est alors ni générée ni payée. Les clips animés coûtent autant avec ou sans fichiers.
 */
export function quoteAt({ kind, view = null, data, model, resolution, photos = 0 }) {
  const q = episodeQuote({ view, kind, data, model, resolution })
  if (!photos || !q.ok || engineOf(model) !== STILLS) return q
  return { ...q, cost: stillsQuote({ seconds: q.seconds, resolution, photos }).cost }
}

/**
 * Qualités de ce modèle pour sa durée (prix sous le plafond, fournisseur disponible) ; [] : modèle indisponible. Trop chère pour les séquences
 * d'un podcast, une qualité reste proposée si elle tient avec moins (fitSequences).
 */
export const qualitiesAt = ({ kind, view, data, model }) =>
  (!model || model.available === false ? [] : model.resolutions.filter((r) => quoteAt({ kind, view, data: fitSequences({ kind, view, data, model, resolution: r }), model, resolution: r }).ok))

/** Qualité sans choix : la moins chère, ou celle par défaut du modèle pour un podcast ou une série (720p en vertical). */
const defaultQuality = (kind, model, all) => (!isNarrated(kind) && all.includes(model.defaultResolution) ? model.defaultResolution : all[0])

/**
 * Modèle et qualité retenus : ceux choisis, sinon ceux de la dernière génération de cette vidéo, sinon « Images + voix off ». Un modèle
 * indisponible laisse la place au premier qui ne l'est pas. La qualité : `defaultQuality`, sauf choix contraire.
 */
export function panelChoice({ kind, view, data, models, picked = null, run = null, defaultModel = STILLS }) {
  const find = (id) => (id ? models.find((m) => m.id === id) ?? null : null)
  const ran = runModelId(run?.model)
  const wanted = find(picked?.model) ?? find(ran) ?? find(defaultModel) ?? models[0] ?? null
  if (!wanted) return { model: null, resolution: null }
  const can = (m) => qualitiesAt({ kind, view, data, model: m })
  const model = can(wanted).length ? wanted : models.find((m) => can(m).length) ?? wanted
  const all = can(model)
  const asked = [picked?.model === model.id ? picked.resolution : null, ran === model.id ? run.resolution : null]
  return { model, resolution: asked.find((r) => all.includes(r)) ?? defaultQuality(kind, model, all) ?? model.resolutions[0] }
}

/** « de 3 à 10 min », « Jusqu’à 45 s, son inclus » : ce que ce modèle fait. */
function reachText(model) {
  const all = model.seconds ?? []
  if (!all.length) return ''
  if (engineOf(model) === STILLS) return `Images fixes, de ${all[0] / 60} à ${all.at(-1) / 60}\u00a0min`
  return `Jusqu’à ${all.at(-1)}\u00a0s${nativeSound(model) ? ', son inclus' : ''}`
}

/**
 * La liste des modèles : [{ id, name, text, length, cost, off }], chacun avec la durée qu'il ferait (`length`, « 30 s ») et son prix : celui de la
 * qualité choisie pour le modèle ouvert, de celle sans choix (`defaultQuality`) pour les autres ; `photosFor(modèle)` : photos que chacun utiliserait.
 */
export function modelRows({ kind, view, data, models, choice, photosFor = () => 0 }) {
  return models.map((m) => {
    const all = qualitiesAt({ kind, view, data, model: m })
    const off = !all.length
    const resolution = m.id === choice.model?.id && all.includes(choice.resolution) ? choice.resolution : defaultQuality(kind, m, all)
    const own = fitSequences({ kind, view, data, model: m, resolution })
    return {
      id: m.id, name: m.name, text: off ? 'Indisponible pour l’instant' : reachText(m), off, length: off ? '' : lengthText(kind, own, m),
      cost: off ? null : quoteAt({ kind, view, data: own, model: m, resolution, photos: photosFor(m) }).cost,
    }
  })
}

/** Durées que fait ce modèle : [{ id (secondes), label, aria }]. */
export const durationRows = (model) => (model?.seconds ?? []).map((s) => ({ id: s, label: durationText(s), aria: s < 60 ? `${s} secondes` : `${s / 60} minutes` }))
/**
 * Séquences d'un podcast : [{ id, label (« 4 séquences »), note (« 3 min »), off }], avec ce modèle, cette qualité et cette durée. Au-dessus du
 * plafond d'un épisode : « Trop cher ».
 */
export function sequenceChoices({ kind, view, data, model, resolution }) {
  const clip = sequenceSeconds(kind, data, model.id)
  const max = view?.limits?.cost ?? EPISODE_LIMITS.cost
  return PODCAST_SEQUENCES.map((n) => {
    const plan = episodePlan({ modelId: model.id, resolution, seconds: clip * n, clips: n })
    const off = n > 1 && plan.ok && plan.cost > max
    return { id: n, label: plural(n, 'séquence'), off, note: off ? 'Trop cher' : durationText(clip * n) }
  })
}
/** Autre modèle, qualité ou durée : le nombre de séquences choisi, ramené au plus grand qui reste sous le plafond. Rend `data`, ou une copie. */
export function fitSequences({ kind, view, data, model, resolution }) {
  const now = sequencesOf(kind, data)
  if (now < 2 || !model || !resolution) return data
  const n = sequenceChoices({ kind, view, data, model, resolution }).filter((c) => c.id <= now && !c.off).at(-1).id
  return n === now ? data : { ...data, format: { ...data.format, sequences: n } }
}
/** Qualités du modèle pour cette durée : « Standard », « HD », ou « 480p », « 720p », « 1080p ». */
export const qualityRows = ({ kind, view, data, model }) => qualitiesAt({ kind, view, data, model }).map((r) => ({ id: r, label: resolutionLabel(model, r) || r, aria: resolutionLabel(model, r) || r }))

/* Fichiers joints ------------------------------------------------------------------------------------------------------------ */

/** Un nom tel qu'il se cite : « @Karim 01 ». Sans « @ » ni espace en trop, comme le serveur le lit. */
const citeName = (name) => String(name ?? '').replace(/@/g, ' ').replace(/\s+/g, ' ').trim()
/**
 * Ce que « @ » propose dans la description d'un épisode : ses animateurs, ou ses personnages et ses décors (`list` : [{ ref, name, noun }]),
 * avec leur image (`files`, voir resolveImages). Forme de MentionTextarea ; le nom écrit suffit au serveur pour retrouver l'image.
 */
export const citeItems = (list, files = []) => list.map(({ ref, name, noun }) => ({ ref, noun, token: citeName(name) })).filter((x) => x.token)
  .map(({ ref, noun, token }) => ({ key: ref.replace(':', '-'), token, label: token, ...(token.startsWith(noun) ? {} : { sub: noun }), asset: files.find((f) => f.ref === ref)?.asset ?? null }))
/** Expression (sans « @ ») qui reconnaît ces noms dans le texte, le plus long d'abord : « Karim 2 » n'est pas « Karim ». Aucun nom : rien n'est reconnu. */
export const citePattern = (names) => (names.length
  ? `(?:${[...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\wÀ-ɏ])` : '(?!)')

/** Identifiant gardé avec la vidéo : celui du compte dès qu'il existe (valable sur tous les appareils), sinon celui du navigateur. */
export const fileId = (asset) => asset.remoteId ?? asset.id
/** Les fichiers de la vidéo, dans l'ordre : [{ id, kind, name, asset }] ; `asset` null : plus dans la bibliothèque. */
export function resolveFiles(ids, pool) {
  const seen = new Set()
  return (ids ?? []).map((id) => {
    const asset = pool.find((a) => a.id === id || (a.remoteId != null && a.remoteId === id)) ?? null
    return { id, asset, kind: asset?.kind ?? null, name: asset ? asset.fileName ?? asset.name : 'Fichier introuvable' }
  }).filter((f) => { const k = f.asset?.id ?? f.id; if (seen.has(k)) return false; seen.add(k); return true })
}

/** Les images d'une série ou d'un podcast (`dramaImages`, `hostImages`), comme des fichiers joints : nommées comme leur personnage, gardées même en double. */
export const resolveImages = (images, pool) => images.map(({ image, name, ref }) => {
  const asset = pool.find((a) => a.id === image || (a.remoteId != null && a.remoteId === image)) ?? null
  return { id: image, asset, kind: asset?.kind ?? null, name, ref }
})

/** Fichiers au plus avec ce modèle et cette durée (pub : des photos seulement) : quatre rangées de cinq vignettes, moins si le modèle en prend moins. */
export function filesMax(modelId, seconds, kind) {
  const c = fileCaps(modelId, seconds, kind)
  return Math.min(EPISODE_FILES_MAX, c.images + c.audios)
}
/** Attribut `accept` de la bibliothèque pour ce modèle ; null s'il ne prend aucun fichier. */
export function filesAccept(modelId, seconds, kind) {
  const c = fileCaps(modelId, seconds, kind)
  return [c.images && 'image/*', c.audios && 'audio/*'].filter(Boolean).join(',') || null
}
/** Sous-ligne du bouton « Ajouter tes fichiers ». */
export function filesHint(model, seconds) {
  const c = fileCaps(model?.id, seconds)
  if (!c.images && !c.audios) return `${model?.name ?? 'Ce modèle'} ne prend pas de fichiers`
  return `Facultatif\u00a0: photos, logo${c.audios ? ', son' : ''}`
}

/** Les fichiers que ce modèle utilisera (`used`), et ceux qui ne serviront pas (`unused`, introuvables compris). */
export function splitFiles(files, modelId, seconds, kind) {
  const { used, unused } = sortFiles(files.filter((f) => f.asset), modelId, seconds, kind)
  return { used, unused: files.filter((f) => !f.asset || unused.includes(f)) }
}

const NAMES = { image: ['photo', 'photos'], video: ['vidéo', 'vidéos'], audio: ['son', 'sons'] }
/**
 * L'avis au-dessus du bouton orange : ce que le modèle choisi ne prend pas parmi les fichiers joints. '' : tout servira.
 * `models` : les modèles proposés, pour citer ceux qui prennent des fichiers.
 */
export function filesNotice({ kind, files, model, models, view, data }) {
  if (!files.length || !model) return ''
  const seconds = secondsOf(kind, data, model)
  const thing = kind === 'pub' ? 'de photos' : isNarrated(kind) ? 'de fichiers' : 'd’images' // série, podcast : seulement les images de leurs personnages, décors ou animateurs
  const caps = fileCaps(model.id, seconds, kind)
  if (!caps.images && !caps.audios) {
    const others = models.filter((m) => filesMax(m.id, secondsOf(kind, data, m), kind) > 0 && qualitiesAt({ kind, view, data, model: m }).length).map((m) => m.name)
    return `${model.name} ne prend pas ${thing}.${others.length ? ` Pour t’en servir, choisis ${orList(others)}.` : ''}`
  }
  const { unused } = splitFiles(files, model.id, seconds, kind)
  const out = []
  for (const type of ['video', 'audio', 'image']) {
    const left = unused.filter((f) => f.asset && f.kind === type)
    if (!left.length) continue
    const cap = { image: caps.images, audio: caps.audios, video: 0 }[type]
    const lost = left.length === 1 ? `${left[0].name} ne servira pas` : `${left.length} ${kind === 'pub' ? 'photos' : 'fichiers'} ne serviront pas`
    out.push(cap ? `${model.name} prend ${plural(cap, ...NAMES[type])} au plus${engineOf(model) === STILLS ? ` pour ${durationText(seconds).replace('\u00a0', ' ')}` : ''}\u00a0: ${lost}.` : `${model.name} ne prend pas de ${NAMES[type][1]}\u00a0: ${lost}.`)
  }
  const gone = unused.filter((f) => !f.asset).length
  if (gone && kind === 'pub') out.push(gone === 1 ? 'Une photo est introuvable\u00a0: elle ne servira pas.' : `${gone} photos sont introuvables\u00a0: elles ne serviront pas.`)
  else if (gone && !isDirect(kind)) out.push(gone === 1 ? `L’image «\u00a0${unused.find((f) => !f.asset).name}\u00a0» est introuvable\u00a0: elle ne servira pas.` : `${gone} images sont introuvables\u00a0: elles ne serviront pas.`)
  else if (gone) out.push(gone === 1 ? 'Un fichier est introuvable\u00a0: il ne servira pas.' : `${gone} fichiers sont introuvables\u00a0: ils ne serviront pas.`)
  return out.join(' ')
}

/* Demande, script, états ------------------------------------------------------------------------------------------------------ */

/** La demande telle qu'elle s'enregistre : retours à la ligne gardés, `max` caractères au plus. */
export const cleanRequest = (text, max = BRIEF_CHARS) => [...String(text ?? '')].slice(0, max).join('')

/** Empreinte de la demande dont le script serait tiré maintenant (la même que celle du serveur : @studio/catalog/episodes). */
export const briefOf = ({ kind, data, summary, modelId }) => scriptBrief({ kind, data, ep: { summary }, modelId })
/**
 * Les données avec le récit (« Conte », « Libre ») d'un épisode déjà lancé : celui dont l'empreinte est gardée avec son script. Le récit est
 * commun à la série ; en changer pour un autre épisode ne change pas celui-ci. `recits` : ceux du kit (aucun pour la vidéo faceless),
 * `withRecit(data, récit)` : lib/conteData.js. Les mêmes données si rien ne change, ou si l'empreinte ne répond à aucun récit.
 */
export function withRunRecit({ kind, data, recits, withRecit, known, script, summary, modelId }) {
  const kept = recits && readBrief(known, script)?.brief
  if (!kept || briefOf({ kind, data, summary, modelId }) === kept) return data
  const others = recits.filter((r) => r.id !== data.recit).map((r) => withRecit(data, r.id))
  return others.find((x) => briefOf({ kind, data: x, summary, modelId }) === kept) ?? data
}
/**
 * Il faut écrire un script avant de générer : il n'y en a pas, ou celui qui est là vient d'une autre demande (texte, durée, récit ou type
 * de modèle changés). `known` : empreinte gardée avec le script (`view.briefs`) ; sans elle (script d'avant ce panneau), le script sert tant
 * que rien n'a changé depuis l'ouverture (`opened`). `own` (épisode déjà lancé, demande pas rouverte) : seul compte ce qui est à lui ; les
 * personnages, les animateurs ou l'histoire d'un podcast ou d'une série ont pu changer pour un autre épisode, son script et sa relance restent.
 */
export function needsScript({ script, brief, known, opened, own = false }) {
  const same = own ? ownBrief : (x) => x
  return !String(script ?? '').trim() || same(readBrief(known, script)?.brief ?? opened ?? brief) !== same(brief)
}
/** Le script qu'un nouveau remplacerait porte des modifications à la main (ou l'on n'en sait rien) : à dire avant de le réécrire. */
export const handWritten = ({ script, known }) => Boolean(String(script ?? '').trim()) && (readBrief(known, script)?.edited ?? true)
/** Ce que l'avis en dit (`asked` : c'est la demande elle-même qui le remplace) ; un script d'aucune demande connue ('?' : écrit pour une vidéo plus longue, par exemple) n'accuse pas la demande. */
export const rewriteText = ({ script, known, asked = false }) => (asked ? 'Ta demande partira telle quelle\u00a0: elle remplacera le script actuel.' : readBrief(known, script)?.brief === '?' ? 'Un nouveau script remplacera l’actuel.' : 'Ta demande a changé\u00a0: un nouveau script remplacera l’actuel.')

/** Ce que montre le panneau : 'running', 'failed', 'ready' ou 'input' (la demande, aussi quand on la modifie après une vidéo). */
export function panelView({ e, busy = false, editing = false }) {
  if (busy || isRunning(e)) return 'running'
  if (editing) return 'input'
  return isReady(e) ? 'ready' : e?.status === 'failed' ? 'failed' : 'input'
}

const tally = (t) => (t && Number.isFinite(t.done) && Number.isFinite(t.total) && t.total > 0 ? t : null)
const task = (id, name, state, t = null) => ({ id, name, state, count: state === 'on' && t ? `${t.done} sur ${t.total}` : '' })
/**
 * Les étapes d'une vidéo en préparation : [{ id, name, state: 'done' | 'on' | 'todo', count }]. `scripting` : le script s'écrit (ou les
 * fichiers partent) ; `stills` : moteur choisi, tant que la génération n'est pas lue. Images et voix se font en même temps. Un clip animé
 * est toute la vidéo : ni compte ni montage, sauf pour une vidéo d'avant, faite de plusieurs clips. `asked` : la demande part sans script.
 * Podcast en plusieurs séquences (`sequences`, tant que la génération n'est pas lue) : une ligne par séquence, avec son avancement
 * (`percent(clip)`), puis le collage ; `redo` : le rang de la seule qui est refaite.
 */
export function taskRows({ e = null, scripting = false, stills = true, asked = false, sequences = 1, redo = null, percent = () => '' }) {
  const run = !scripting && isRunning(e)
  const joined = run && e.status === 'assembling'
  const fixed = run && (e.run?.id || e.images || e.parts?.length) ? isStillsRun(e) : stills
  const state = (t) => (scripting ? 'todo' : joined || (t && t.done >= t.total) ? 'done' : 'on')
  const head = task('script', 'Script', scripting ? 'on' : 'done')
  const end = task('montage', 'Montage', joined ? 'on' : 'todo')
  if (fixed) {
    const images = run ? tally(e.images) : null
    const voices = run ? tally(e.voices) : null
    return [head, task('images', 'Images', state(images), images), task('voices', 'Voix off', state(voices), voices), end]
  }
  const parts = run && Array.isArray(e.parts) ? e.parts : []
  if (sequences > 1) {
    const only = run ? e.redo ?? null : redo
    const rows = Array.from({ length: sequences }, (_, i) => {
      const p = parts.find((x) => x.index === i)
      const over = joined || p?.status === 'done' || (only != null && only !== i)
      return { id: `p${i}`, name: `Séquence ${i + 1}`, state: over ? 'done' : scripting ? 'todo' : 'on', count: !over && p ? percent(p) : '' }
    })
    return [head, ...rows, { ...end, name: 'Collage' }]
  }
  if (parts.length < 2) return asked ? [task('clips', 'Clip animé', 'on')] : [head, task('clips', 'Clip animé', scripting ? 'todo' : 'on')]
  const clips = tally({ done: parts.filter((p) => p.status === 'done').length, total: parts.length })
  return [head, task('clips', 'Clips animés', state(clips), clips), end]
}

/** Première phrase de la demande, sans son point final, pour la carte « Ta demande ». */
export function subjectOf(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  const first = /^.*?[.!?…](?=\s|$)/.exec(t)?.[0] ?? t
  return first.replace(/[.…]+$/, '')
}
/** « L’histoire de Mansa Musa. Images + voix off, 3 min, 64,9 cauris, 2 fichiers ». `seconds` : sa durée ; `style`, `photos` : ceux d'une pub (« UGC, Happy Wan, 15 s, 27 cauris, 3 photos »). */
export function requestLine({ text, style = null, model, seconds, cost = null, files = 0, photos = 0 }) {
  const s = subjectOf(text)
  const facts = [style, model, seconds ? durationText(seconds) : null, Number.isFinite(cost) && cost > 0 ? caurisWord(cost) : null, files ? plural(files, 'fichier') : null, photos ? plural(photos, 'photo') : null].filter(Boolean).join(', ')
  return [s && (/[!?]$/.test(s) ? s : `${s}.`), facts].filter(Boolean).join(' ')
}

/** « Solde insuffisant : il manque 12,4 cauris. » */
export const shortText = (missing) => `Solde insuffisant\u00a0: il manque ${cauris(missing)}\u00a0cauri${missing >= 2 ? 's' : ''}.`

// Refus propres à l'écriture du script ; tout autre code vient du lancement de la vidéo (le même texte qu'un lancement direct).
const SCRIPT_CODES = ['episode_empty', 'daily_limit', 'daily_failures', 'busy', 'refused', 'not_loaded', 'write_pending', 'unavailable', 'episode_not_found', 'provider', 'moderation']
/** L'issue d'une demande reste inconnue (pas de réponse, attente abandonnée) : elle a pu être faite quand même. */
export const unknownOutcome = (err) => isPending(err) || err?.body?.error === 'unreachable'
// La demande envoyée telle quelle (un seul clip) : ces refus parlent d'elle, jamais d'un script que l'utilisateur n'a pas.
const ASKED = {
  moderation: 'La modération a refusé ta demande ou les réglages de la série (concept, voix décrite). Reformule, puis réessaie. Rien n’a été facturé.',
  part_refused: `${REFUSED_ASK_TEXT} Rien n’a été facturé.`,
  provider: 'La vidéo n’a pas pu partir. Réessaie dans un instant.',
}
const askedErrorText = (code, b, kind) => (kind === 'pub' && code === 'moderation' ? 'La modération a refusé ta demande. Reformule, puis réessaie. Rien n’a été facturé.' : code === 'script_too_long'
  ? `Ta demande est trop longue pour ce modèle${Number.isFinite(b?.max) ? ` (${b.max} caractères au plus, réglages compris)` : ''}\u00a0: raccourcis-la ou choisis un autre modèle.`
  : Object.hasOwn(ASKED, code ?? 'provider') ? ASKED[code ?? 'provider'] : null)
/**
 * Texte d'un « Générer la vidéo » (ou « l'épisode ») refusé. `scripting` : l'erreur vient de la demande de script (et non du lancement qui
 * la suit) ; `asked` : la demande part sans script.
 */
export function launchErrorText(err, { kind, scripting = false, asked = false } = {}) {
  const code = typeof err === 'string' ? err : err instanceof ApiError ? err.body?.error : null
  const own = asked ? askedErrorText(code, err?.body, kind) : null
  if (own) return own
  return scripting && (code == null || SCRIPT_CODES.includes(code)) ? scriptErrorText(err, { kind }) : episodeErrorText(err, { kind })
}
