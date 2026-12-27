/**
 * Les projets vidéo (animation, vidéo faceless, podcast, série) : un épisode à la fois. Règles et textes communs au panneau et à la scène
 * (components/project/NarratedPanel.jsx, NarratedStage.jsx), sans React ni DOM (testés sous `node --test`).
 *
 * Un conte est une entrée de la saison de la production, `{ id, title, summary, files? }` (voir lib/facelessData.js `narratedShape`) :
 * la demande est son `summary`, le titre peut rester vide (l'IA en propose un avec le script). La page crée les contes
 * elle-même, par l'enregistrement ordinaire de la production, toujours avec un identifiant explicite jamais repris (`taleId`).
 * Tant que rien n'y est tapé, un nouveau conte n'est qu'un brouillon de la page (son id n'est pas encore dans la saison).
 * Un conte est « commencé » dès qu'il a un titre, une idée, un script ou une génération : les listes et les compteurs ne montrent
 * que ceux-là, sans compléter jusqu'au nombre du format (`format.episodes` n'est plus lu par ces écrans).
 */
import { DRAMA_LIMITS } from './dramaData.js'
import { PODCAST_LIMITS } from './podcastData.js'
import { isReady, isRunning, isStillsRun, episodeWords, settledText, unitName, yourUnit } from './episodeRun.js'

export const TALES_MAX = 20 // entrées de la saison, comme l'API
/** Podcast et série : une saison s'y écrit aussi d'un coup, plus longue. */
export const talesMax = (kind) => ({ podcast: PODCAST_LIMITS.season, drama: DRAMA_LIMITS.season })[kind] ?? TALES_MAX
/** Podcast ou série : la saison s'écrit d'un coup si on veut, et chaque épisode porte son numéro (« Générer l’épisode 2 »). */
export const isShow = (kind) => kind === 'podcast' || kind === 'drama'
export const TALE_TITLE_MAX = 70

const list = (season) => (Array.isArray(season) ? season : [])
const str = (v) => (typeof v === 'string' ? v : '')

/**
 * Identifiant d'un nouveau conte : « t » puis l'horloge `clock` (millisecondes) en base 36, jamais repris : s'il est déjà dans
 * `season`, l'horloge avance d'un cran jusqu'à un identifiant libre. Lettres et chiffres seulement, 24 caractères au plus.
 */
export function taleId(clock, season = []) {
  const taken = new Set(list(season).map((e) => e?.id))
  let t = Math.max(0, Math.trunc(Number(clock)) || 0)
  let id = `t${t.toString(36)}`
  while (taken.has(id)) { t += 1; id = `t${t.toString(36)}` }
  return id.slice(0, 24)
}

/** Titre proposé par l'IA : une ligne, sans espaces autour, `max` caractères au plus ; '' s'il n'est pas utilisable. */
export const cleanTitle = (text, max = TALE_TITLE_MAX) => [...str(text).replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim()
/** « 64 / 220 », « 5 840 / 15 000 » : compteur d'un champ. */
export const counterText = (n, max) => `${Number(n).toLocaleString('fr-FR')} / ${Number(max).toLocaleString('fr-FR')}`

/**
 * La saison avec le conte `id` modifié par `patch` ({ title?, summary?, files? }), ajouté en fin de saison s'il n'y est pas encore (le
 * brouillon devient un conte à la première frappe). Saison pleine (`max`, voir talesMax) : rien n'est ajouté, la saison est rendue telle quelle.
 */
export function upsertTale(season, id, patch = {}, max = TALES_MAX) {
  const all = list(season)
  if (typeof id !== 'string' || !id) return all
  if (all.some((e) => e.id === id)) return all.map((e) => (e.id === id ? { ...e, ...patch } : e))
  if (all.length >= max) return all
  return [...all, { id, title: '', summary: '', ...patch }]
}

/**
 * Le conte ouvert est un brouillon (`currentTale`) dans une saison pleine : rien n'y peut être tapé ni proposé. Les chemins du
 * parcours n'y mènent pas (`newTale`, `startTale`) ; seule une saison remplacée ailleurs (conflit d'enregistrement) le peut.
 */
export const isFullDraft = (tales, cur, max = TALES_MAX) => Boolean(cur?.draft) && (tales ?? []).length >= max

/**
 * Titre proposé par l'IA avec le script : posé seulement si le conte n'en a pas et n'a encore aucune génération (`run` : le changer
 * après périmerait la vidéo). Rend la saison (la même si rien ne change).
 */
export function applyTitle(season, id, title, { run = false } = {}) {
  const all = list(season)
  const t = cleanTitle(title)
  const cur = all.find((e) => e.id === id)
  if (!t || !cur || run || str(cur.title).trim()) return all
  return all.map((e) => (e.id === id ? { ...e, title: t } : e))
}

/** États d'un conte, du moins au plus avancé ; `stale` : vidéo prête d'une version précédente (« À régénérer »). */
export const TALE_STATUSES = ['idea', 'written', 'busy', 'ready', 'failed', 'stale']

/**
 * État d'un conte d'après son épisode sur le serveur (`e`, lib/useEpisodes.js `byId`) et son script (`script` : le texte du champ,
 * sinon celui du serveur) : `busy` (génération en cours), `stale` (vidéo prête que le serveur dit périmée), `ready`, `failed`,
 * `written` (un script, jamais généré), `idea` sinon.
 */
export function taleStatus(e = null, script = '') {
  if (isRunning(e)) return 'busy'
  if (isReady(e)) return e.stale ? 'stale' : 'ready'
  if (e?.status === 'failed') return 'failed'
  return str(script).trim() ? 'written' : 'idea'
}

/** Libellé de la pastille : « Idée », « Écrit », « En cours », « Prêt », « Échec », « À régénérer » (accordé : « Écrite », « Prête »). */
export function statusText(status, kind = 'conte') {
  const e = episodeWords(kind).e
  return { idea: 'Idée', written: `Écrit${e}`, busy: 'En cours', ready: `Prêt${e}`, failed: 'Échec', stale: 'À régénérer' }[status] ?? 'Idée'
}
/** Ce que StatusPill et EpisodeGrid attendent pour cet état : { status, tone?, statusLabel }. */
export function statusPill(status, kind = 'conte') {
  const label = statusText(status, kind)
  if (status === 'stale') return { status: 'ready', tone: 'stale', statusLabel: label }
  return { status: status === 'idea' ? 'todo' : status, statusLabel: label }
}

/** Nom affiché : le titre, sinon « Épisode N » (« Vidéo N »), N étant le rang du conte dans la saison. Pub : « Version B », toujours. */
export const taleName = (kind, title, n) => (kind === 'pub' ? '' : str(title).trim()) || unitName(kind, n)

/**
 * Les contes de la saison, dans l'ordre, avec leur rang et leur état : [{ id, n, title, summary, script, status, started, e }].
 * `byId` : épisodes du serveur ; `scripts` : scripts en cours de saisie ({ id: { text } }, lib/useEpisodes.js). `started` : le conte
 * a un titre, une idée, un script ou une génération. `kind` 'pub' : une version qui n'a que des photos reprises d'une autre (`carried`)
 * n'est pas commencée ; `style` : le sien.
 */
export function taleList(season, byId = {}, scripts = {}, kind = null) {
  return list(season).map((s, i) => {
    const e = byId?.[s.id] ?? null
    const script = str(scripts?.[s.id]?.text ?? e?.script)
    const title = str(s.title).trim()
    const summary = str(s.summary)
    const ran = Boolean(e) && (Boolean(e.run) || (e.status != null && e.status !== 'idle'))
    const files = list(s.files) // fichiers joints
    return { id: s.id, n: i + 1, title, summary, ...(files.length ? { files } : {}), ...(s.style ? { style: s.style } : {}), script, status: taleStatus(e, script), started: Boolean(title || summary.trim() || (files.length && !(kind === 'pub' && s.carried)) || script.trim() || ran), e }
  })
}
/** Les contes commencés seulement (listes, compteurs, grille de la scène). */
export const startedTales = (tales) => (tales ?? []).filter((t) => t.started)
/** Ceux de la scène : les commencés et celui qui est ouvert, même vide (sauf saison pleine). */
export function stageTales(tales, cur, max = TALES_MAX) {
  const all = tales ?? []
  const shown = all.filter((t) => t.started || t.id === cur?.id)
  return cur?.draft && !isFullDraft(all, cur, max) ? [...shown, cur] : shown
}
/** Une vidéo existe pour ce conte (« Prêt », « À régénérer » compris). */
export const hasVideo = (t) => t?.status === 'ready' || t?.status === 'stale'

/**
 * Le conte affiché : celui de la saison, ou le brouillon de la page (`id` pas encore dans la saison : rang suivant, tout vide).
 * `scripts`, `byId` : comme `taleList`, pour un brouillon dont le script ou l'épisode existerait déjà.
 */
export function currentTale(tales, id, total = (tales ?? []).length) {
  return (tales ?? []).find((t) => t.id === id) ?? { id, n: total + 1, title: '', summary: '', script: '', status: 'idea', started: false, e: null, draft: true }
}

/**
 * Un conte neuf (« Nouvel épisode ») : une entrée restée vide de la saison si elle en a une (elle n'est dans aucune liste), sinon
 * un brouillon. null : saison pleine.
 */
export function newTale(tales, clock, max = TALES_MAX) {
  const all = tales ?? []
  const blank = all.find((t) => !t.started)
  return blank ? { id: blank.id, n: blank.n, draft: false } : freshTale(all, clock, max)
}
const freshTale = (all, clock, max) => (all.length >= max ? null : { id: taleId(clock, all), n: all.length + 1, draft: true })

/**
 * Pub, « Faire une autre version » ou tuile « + » : les données du projet où la version `id`, neuve ou restée vide, part des photos et du
 * style de `from`, et du `format` de sa vidéo. Rien à reprendre, ou rien de changé : les mêmes données (aucun enregistrement).
 */
export function nextVersion(data, from, id, { format = data.format, max = TALES_MAX } = {}) {
  if (!from?.started || from.id === id) return data
  const files = from.files ?? []
  const style = from.style ?? data.style
  const next = { ...data, format, style, season: upsertTale(data.season, id, { files, carried: files.length > 0, style }, max) }
  const plain = (d) => JSON.stringify([d.format, d.style, list(d.season).map((e) => [e.id, e.title, e.summary, e.files ?? [], Boolean(e.carried), e.style])])
  return plain(next) === plain(data) ? data : next
}

/**
 * La vidéo qu'ouvre la tuile « + » de la scène : celle qui est ouverte si elle est encore vide (pas deux vides d'affilée), sinon une
 * neuve (`newTale`). null : saison pleine.
 */
export const tileTale = (tales, cur, clock, max = TALES_MAX) => (cur && !cur.started && !isFullDraft(tales, cur, max) ? cur : newTale(tales, clock, max))

/** « Faire un autre épisode » d'une saison déjà écrite : le prochain épisode à faire après `cur`, sinon un neuf (`newTale`). */
export const nextTale = (tales, cur, clock, max = TALES_MAX) =>
  startedTales(tales).find((t) => t.n > (cur?.n ?? 0) && (t.status === 'idea' || t.status === 'written')) ?? newTale(tales, clock, max)

/**
 * Le conte ouvert à l'arrivée : le premier commencé qui n'a pas encore de vidéo, sinon le dernier commencé, sinon un conte neuf
 * (`newTale`). Rend son id (null seulement pour une saison pleine d'entrées vides, qui n'existe pas en pratique).
 */
export function startTale(tales, clock, max = TALES_MAX) {
  const started = startedTales(tales)
  const open = started.find((t) => !hasVideo(t))
  if (open) return open.id
  if (started.length) return started[started.length - 1].id
  return newTale(tales, clock, max)?.id ?? (tales?.[0]?.id ?? null)
}

/** Podcast et série : la saison a-t-elle été écrite ? Un titre sans vidéo ni script vient d'elle (un épisode fait seul reçoit les deux). */
export const seasonWritten = (tales) => {
  const titled = startedTales(tales).filter((t) => t.title)
  return titled.length >= 6 || titled.some((t) => t.status === 'idea')
}

/** « Aucun épisode prêt », « 1 prêt », « 2 prêts » (« Aucune vidéo prête », « 2 prêtes »), « 1 prêt sur 30 » (saison) : à côté du titre de la grille. */
export function readyLabel(tales, kind = 'conte') {
  const w = kind === 'pub' ? { noun: 'version', ready: 'prête', e: 'e' } : episodeWords(kind)
  const all = startedTales(tales)
  const n = all.filter(hasVideo).length
  if (!n) return `Aucun${w.e} ${w.noun} ${w.ready}`
  return `${n} ${w.ready}${n > 1 ? 's' : ''}${isShow(kind) && all.length > 1 ? ` sur ${all.length}` : ''}`
}

const tally = (t) => (t && Number.isFinite(t.done) && Number.isFinite(t.total) && t.total > 0 ? `${t.done}/${t.total}` : '')

/** Ce qui a été gardé d'une génération en échec, quand le serveur le dit : « Gardé : images 30/30 · voix 3/5. », sinon ''. */
export function keptText(e) {
  if (!e) return ''
  if (isStillsRun(e)) {
    const parts = [tally(e.images) && `images ${tally(e.images)}`, tally(e.voices) && `voix ${tally(e.voices)}`].filter(Boolean)
    return parts.length ? `Gardé\u00a0: ${parts.join(' · ')}.` : ''
  }
  const p = Array.isArray(e.parts) ? e.parts : []
  const done = p.filter((x) => x.status === 'done').length
  return p.length > 1 && done > 0 ? `Gardé\u00a0: ${done} ${e.run?.sequences > 1 ? 'séquence' : 'clip'}${done > 1 ? 's' : ''} sur ${p.length}.` : ''
}

/** Vidéo en création : générée, ou dont le script s'écrit ou le lancement part. Sans identifiant (projet pas encore chargé), jamais. */
export const taleRunning = (t, { writing, launching } = {}) => t.status === 'busy' || (t.id != null && t.id !== '' && (writing === t.id || launching === t.id))

/**
 * Textes du parcours selon le format (« épisode » d’une animation, « vidéo » d’une chaîne faceless), accordés et élidés (`episodeWords`). Une ligne chacun.
 * `n` : le numéro de l'épisode, dit par l'action d'un podcast ou d'une série (« Générer l’épisode 2 »).
 */
export function taleWords(kind = 'conte', n = null) {
  const w = episodeWords(kind)
  const pub = kind === 'pub'
  const yours = yourUnit(kind)
  const noun = pub ? 'version' : w.noun
  const max = talesMax(kind)
  const no = isShow(kind) && n ? `\u00a0${n}` : ''
  const Ton = yours[0].toUpperCase() + yours.slice(1)
  const now = `${w.the} actuel${w.e ? 'le' : ''}`
  return {
    fresh: pub ? 'Nouvelle version' : w.New,
    full: `${max} ${noun}s au plus`,
    fullWhy: `${max} ${noun}s au plus.`,
    ask: `Décris ${yours}`,
    askPlaceholder: {
      faceless: 'Le sujet, l’ambiance, ce qu’on doit voir.', podcast: 'Le sujet, les questions, le ton.', drama: 'Ce qui se passe, où, et comment ça finit.',
      pub: 'Ton produit, à qui tu le vends, ce qui se passe',
    }[kind] ?? 'Qui, où, et ce qui arrive.',
    askFirst: `Décris d’abord ${yours}.`,
    make: `Générer ${w.the}${no}`,
    making: `Génération ${w.of}${no}…`,
    remake: `Refaire ${w.the}${no}`,
    relaunch: `Relancer ${w.the}${no}`,
    another: `Faire un${w.e} autre ${noun}`,
    keep: `Garder ${now}`,
    downloadOld: `Télécharger ${now}`,
    waitOther: `Un${w.e} autre ${w.noun} se prépare\u00a0: attends un instant.`,
    preparing: `${Ton} se prépare`,
    readyTitle: `${Ton} est ${w.ready}`,
    scriptOf: `Script ${w.of}`,
    staleTitle: 'Le texte a changé depuis cette vidéo.',
  }
}

/**
 * L'annonce `notice` redit ce que montre déjà le panneau : l'échec du conte `n` (`settledText`) au-dessus de sa carte d'échec, ou son
 * lancement (« Génération de l’épisode 2 lancée. ») au-dessus de sa carte de génération. Elle n'est alors pas montrée ; pour un autre
 * conte, si. `e` : l'épisode du conte ouvert.
 */
export function noticeShown(notice, { kind = 'conte', n, e = null } = {}) {
  const text = str(notice)
  if (!text || !e) return Boolean(text)
  if (e.status === 'failed' && !isRunning(e) && text === settledText({ status: 'failed' }, n, kind)) return false
  const of = episodeWords(kind).of
  if (isRunning(e) && [`Génération ${of} ${n} lancée.`, `Relance ${of} ${n} lancée.`].some((h) => text.startsWith(h))) return false
  return true
}

/**
 * Écritures de saison (`name: 'season'`) terminées et encore listées par la lecture des épisodes : ces formats n'écrivent plus de
 * saison entière, leur résultat n'est donc jamais intégré ; il ne reste qu'à en accuser réception, une fois chacune (`seen` : ids
 * déjà accusés ici). Une écriture encore en cours est laissée : elle sera accusée à la lecture qui la dira terminée. Rend les ids.
 */
export function retiredSeasonWrites(writes, seen = new Set()) {
  return (Array.isArray(writes) ? writes : [])
    .filter((w) => w && typeof w === 'object' && w.name === 'season' && typeof w.id === 'string' && w.id && (w.status === 'done' || w.status === 'failed') && !seen.has(w.id))
    .map((w) => w.id)
}
