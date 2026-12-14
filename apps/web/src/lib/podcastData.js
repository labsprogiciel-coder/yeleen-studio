/**
 * Données d'une production podcast (`kind: 'podcast'`, voir lib/productions.js) : forme, défauts, normalisation et petits calculs
 * d'affichage. Pur (ni React ni DOM) : testé sous Node (test/podcastData.test.js).
 *
 * `normalizePodcast` est une copie de celle de l'API (apps/api/src/productions.js), voulue : pas de paquet partagé entre le site et
 * le Worker. Les deux doivent rester d'accord, à l'octet près : le test les compare quand l'API est dans le même dépôt.
 * Le site s'en sert pour l'état initial d'un podcast neuf, pour relire ce qui vient du serveur ou du stockage local, et dans le
 * repli simulé (sans API). Elle ne rogne ni ne met en forme le texte : l'enregistrement suit la frappe sans déplacer le curseur.
 *
 * { concept ≤ 600, format: { episodes, minutes, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   hosts: [{ id, name ≤ 40, voice ≤ 40 }] (exactement 2), studio (plateau d'examples.js), options: { id: booléen } (20 au plus),
 *   exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (24 au plus ; vide : saison pas encore écrite) } ;
 *   le nom de l'émission est le `title` de la production (80 au plus).
 */
import { PODCAST } from '../components/project/examples.js'
import { initials } from './projectKit.js'

/** Longueurs maximales (attribut maxLength des champs, mêmes bornes que l'API). */
export const PODCAST_LIMITS = {
  title: 80, concept: 600, outline: 8, segmentId: 24, segmentTitle: 60, segmentDuration: 12, hostName: 40, hostVoice: 40, options: 20, exports: 10,
  season: 24, episodeTitle: 70, episodeSummary: 220,
}
/** Choix du format : nombre d'épisodes, durée d'un épisode (minutes), cadre. Défauts : 12, 5, 16:9. */
export const PODCAST_FORMAT = { episodes: [6, 8, 10, 12, 20, 24], minutes: [3, 5, 10, 15, 20], ratio: ['16:9', '9:16'] }
export const PODCAST_FORMAT_DEFAULT = { episodes: 12, minutes: 5, ratio: '16:9' }
/** Plateaux : ceux du podcast d'exemple, le premier par défaut (l'API garde la même liste). */
export const PODCAST_STUDIOS = PODCAST.studios.map((s) => s.id)
// Déroulé par défaut : les libellés du podcast d'exemple, sous des identifiants fixes (les mêmes que l'API).
const OUTLINE_IDS = ['the', 'sujet', 'question', 'fin']
export const PODCAST_OUTLINE = PODCAST.concept.outline.map((o, i) => ({ id: OUTLINE_IDS[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
export const PODCAST_HOSTS = [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }]
/** Taille maximale du JSON de `data` (octets) : au-delà, l'API répond 413 `too_large`. 32 Ko : une saison de 24 épisodes accentués y tient. */
export const MAX_DATA_BYTES = 32 * 1024

// Texte : chaîne gardée telle quelle, nombre fini converti, le reste vide. Caractères de contrôle retirés (sauf tabulation et retour
// à la ligne si `lines`), coupé en points de code (jamais une moitié d'emoji).
const CONTROL = /[\u0000-\u001f\u007f]/g
const CONTROL_INLINE = /[\u0000-\u0008\u000b-\u001f\u007f]/g
export function text(v, max, { lines = false } = {}) {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return [...s.replace(lines ? CONTROL_INLINE : CONTROL, '').slice(0, max * 2)].slice(0, max).join('')
}
const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
const oneOf = (v, list, fallback) => { const n = typeof list[0] === 'number' && (typeof v === 'string' || typeof v === 'number') ? Number(v) : v; return list.includes(n) ? n : fallback }
// Identifiant d'élément (ligne du déroulé, animateur, épisode) : lettres, chiffres, « _ » et « - » ; vide ou déjà pris : `fallback`, rendu unique.
function ids(items, max, fallback) {
  const seen = new Set()
  return items.map((it, i) => {
    let id = typeof it.id === 'string' ? it.id.replace(/[^\w-]/g, '').slice(0, max) : ''
    if (!id || seen.has(id)) { id = fallback(i); for (let n = 2; seen.has(id); n++) id = `${fallback(i)}-${n}`.slice(0, max) }
    seen.add(id)
    return { ...it, id }
  })
}
// Cases à cocher { id: booléen } : clés valides seulement (une clé trop longue est ignorée, pas coupée), `true` strict, `max` entrées.
const KEY = /^[\w-]{1,40}$/
const flags = (v, max) => Object.fromEntries((isObject(v) ? Object.entries(v) : []).filter(([k]) => KEY.test(k)).slice(0, max).map(([k, b]) => [k, b === true]))

/**
 * Données d'un podcast, normalisées comme par l'API : types forcés, longueurs bornées, champs inconnus retirés, défauts remplis.
 * Un déroulé absent (pas une liste) prend celui par défaut ; une liste vide reste vide. Animateurs manquants complétés, en trop retirés.
 * Saison absente (pas une liste) : vide, pas encore écrite. normalizePodcast() → le podcast vide (état initial d'une production pas encore enregistrée).
 */
export function normalizePodcast(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  const outline = Array.isArray(d.outline)
    ? ids(d.outline.filter(isObject).slice(0, 8).map((o) => ({ id: o.id, title: text(o.title, 60), duration: text(o.duration, 12) })), 24, (i) => `o${i + 1}`)
    : PODCAST_OUTLINE.map((o) => ({ ...o }))
  const given = Array.isArray(d.hosts) ? d.hosts.filter(isObject).slice(0, 2) : []
  const hosts = ids(PODCAST_HOSTS.map((def, i) => (given[i] ? { id: given[i].id, name: text(given[i].name, 40), voice: text(given[i].voice, 40) } : { ...def })), 24, (i) => PODCAST_HOSTS[i].id)
  const season = Array.isArray(d.season)
    ? ids(d.season.filter(isObject).slice(0, 24).map((e) => ({ id: e.id, title: text(e.title, 70), summary: text(e.summary, 220) })), 24, (i) => `ep${i + 1}`)
    : []
  return {
    concept: text(d.concept, 600, { lines: true }),
    format: { episodes: oneOf(f.episodes, PODCAST_FORMAT.episodes, 12), minutes: oneOf(f.minutes, PODCAST_FORMAT.minutes, 5), ratio: oneOf(f.ratio, PODCAST_FORMAT.ratio, '16:9') },
    outline,
    hosts,
    studio: oneOf(d.studio, PODCAST_STUDIOS, PODCAST_STUDIOS[0]),
    options: flags(d.options, 20),
    exports: flags(d.exports, 10),
    season,
  }
}

/** Nom d'une production (nom de l'émission), comme l'API : 80 caractères au plus, sur une ligne. */
export const normalizeTitle = (v) => text(v, PODCAST_LIMITS.title)

/** Taille en octets du JSON de `data`, telle que l'API la mesure. */
export const dataBytes = (data) => new TextEncoder().encode(JSON.stringify(data)).length

/* Affichage --------------------------------------------------------------------------------------------------------------- */

/** Libellés des choix de format : « 12 épisodes », « ≈ 5 min », « 16:9 · YouTube ». */
export const episodesLabel = (n) => `${n} épisodes`
export const minutesLabel = (m) => `≈ ${m} min`
export const RATIO_LABELS = { '16:9': '16:9 · YouTube', '9:16': '9:16 · Shorts' }

/**
 * Durée écrite à la main (déroulé) en secondes, ou null si elle ne se lit pas : « 0:40 », « 1:02:05 », « ≈ 3 min », « 1 min 30 »,
 * « 30 s », « 1 h », « 1,5 min ». Un nombre seul compte en minutes (« 3 » : trois minutes).
 */
export function durationSeconds(value) {
  const s = String(value ?? '').toLowerCase().replace(/[≈~]/g, '').replace(/,/g, '.').trim()
  if (!s) return null
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((n, p) => n * 60 + Number(p), 0)
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60)
  const re = /(\d+(?:\.\d+)?)\s*(min|mn|sec|h|m|s)?\s*/gy
  let total = 0
  let unit = null
  let m
  let at = 0
  while (at < s.length && (m = re.exec(s))) {
    at = re.lastIndex
    // Sans unité, un nombre qui suit une unité en prend la suivante : « 1 min 30 » → 30 s, « 1 h 20 » → 20 min.
    const u = m[2] ?? (unit === 'h' ? 'min' : unit === 'min' ? 's' : null)
    if (!u) return null
    const k = u === 'h' ? 3600 : u === 's' || u === 'sec' ? 1 : 60
    total += Number(m[1]) * k
    unit = k === 3600 ? 'h' : k === 60 ? 'min' : 's'
  }
  return at === s.length ? Math.round(total) : null
}

/**
 * Chapitres d'un épisode déduits du déroulé : { t, label } dans l'ordre, `t` en secondes cumulées ; dès qu'une durée précédente ne
 * se lit pas, `t` vaut « – » (temps inconnu). Libellé vide : « Partie n ».
 */
export function podcastChapters(outline = []) {
  let t = 0
  return outline.map((o, i) => {
    const c = { t: t == null ? '–' : t, label: o.title.trim() || `Partie ${i + 1}` }
    const d = durationSeconds(o.duration)
    t = t == null || d == null ? null : t + d
    return c
  })
}

/**
 * Épisodes de la saison pour la grille et le lecteur : ceux de la saison écrite (`season`, statut 'written', leur titre et leur
 * résumé), puis, si le format en demande plus, les suivants « Sujet à venir » (statut 'todo'). Total : le format, ou la saison
 * écrite si elle en compte plus (rien d'écrit n'est caché). Les `shown` premiers seulement ; `rest` : le nombre de ceux qui ne sont
 * pas montrés. Identifiants `ep1`, `ep2`… dans l'ordre (l'épisode choisi reste le même quand la saison est réécrite).
 * Rend aussi `written` (épisodes écrits), `meta` (« 12 écrits », « 12 à écrire », « 6 écrits · 6 à écrire ») et `more` (la case
 * finale de la grille : « + 12 épisodes à écrire », « + 12 épisodes écrits », null s'il n'en reste pas).
 */
export function podcastEpisodes(format, shown = 12, season = []) {
  const written = Array.isArray(season) ? season : []
  const n = oneOf(format?.episodes, PODCAST_FORMAT.episodes, PODCAST_FORMAT_DEFAULT.episodes)
  const total = Math.max(n, written.length)
  const items = Array.from({ length: Math.min(total, shown) }, (_, i) => {
    const e = written[i]
    return e
      ? { id: `ep${i + 1}`, title: e.title.trim() || `Épisode ${i + 1}`, summary: e.summary.trim(), status: 'written' }
      : { id: `ep${i + 1}`, title: 'Sujet à venir', status: 'todo' }
  })
  const todo = total - written.length
  const rest = total - items.length
  const restTodo = Math.min(rest, todo)
  const meta = [written.length && `${written.length} écrit${written.length > 1 ? 's' : ''}`, todo && `${todo} à écrire`].filter(Boolean).join(' · ')
  const eps = `+ ${rest} épisode${rest > 1 ? 's' : ''}`
  const more = !rest ? null : restTodo === rest ? `${eps} à écrire` : restTodo === 0 ? `${eps} écrit${rest > 1 ? 's' : ''}` : eps
  return { items, total, rest, written: written.length, meta, more }
}

/** Animateurs nommés (nom non vide), avec leurs initiales, dans l'ordre. */
export const namedHosts = (hosts = []) => hosts.filter((h) => h.name.trim()).map((h) => ({ ...h, name: h.name.trim(), initials: initials(h.name) }))

/* Prompt d'un épisode (étape Épisodes) ---------------------------------------------------------------------------------- */

/**
 * Nom d'un animateur en mention : « @Aminata », « @Mame-Coumba » (espaces et ponctuation deviennent des traits d'union, comme les
 * mentions de lib/projectKit.js), null si le nom ne fait pas une mention (vide, ou ne commence pas par une lettre : « 2Pac »).
 */
export function hostMention(name) {
  const handle = String(name ?? '').trim().split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean).join('-')
  return /^\p{L}/u.test(handle) ? `@${handle}` : null
}

/** Mentions surlignées dans le prompt d'un épisode : @Studio puis les animateurs nommés (sans @, pour PromptBox `known`). */
export const podcastMentions = (hosts = []) => ['Studio', ...hosts.map((h) => hostMention(h?.name)).filter(Boolean).map((m) => m.slice(1))]

// Phrase terminée par un point (sauf si elle finit déjà par une ponctuation forte ou un guillemet fermant).
const sentence = (s) => (/[.!?…»"]$/.test(s) ? s : `${s}.`)
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/**
 * Prompt de l'épisode `index` (0 pour le premier) d'un podcast (`data` normalisé), dans l'esprit de celui du podcast d'exemple :
 * plateau en @Studio, animateurs nommés en @Nom, titre et résumé de l'épisode, déroulé, durée et cadre. Rien d'inventé : un nom,
 * un titre ou une partie du déroulé vide est omis. Épisode pas encore écrit (au-delà de la saison) : ''.
 */
export function podcastEpisodePrompt(data, index) {
  const d = data ?? {}
  const season = Array.isArray(d.season) ? d.season : []
  const ep = Number.isInteger(index) && index >= 0 ? season[index] : null
  if (!ep) return ''
  const studio = PODCAST.studios.find((s) => s.id === d.studio) ?? PODCAST.studios[0]
  const hosts = (Array.isArray(d.hosts) ? d.hosts : []).map((h) => hostMention(h?.name)).filter(Boolean)
  const who = hosts.length >= 2 ? `${hosts.slice(0, -1).join(', ')} et ${hosts.at(-1)}` : hosts.length === 1 ? `${hosts[0]} et son co-animateur` : 'Deux animateurs'
  const title = String(ep.title ?? '').trim()
  const summary = String(ep.summary ?? '').trim()
  const outline = (Array.isArray(d.outline) ? d.outline : [])
    .map((o) => ({ title: String(o?.title ?? '').trim(), duration: String(o?.duration ?? '').trim() }))
    .filter((o) => o.title)
    .map((o) => (o.duration ? `${o.title} (${o.duration})` : o.title))
  const f = d.format ?? {}
  const parts = [
    `Podcast vidéo, plateau @Studio : ${lowerFirst(studio.name)}, ${lowerFirst(studio.desc)}.`,
    `${who}, face à face.`,
    title ? `Épisode ${index + 1} : « ${title} ».` : `Épisode ${index + 1}.`,
    summary && sentence(summary),
    outline.length > 0 && `Déroulé : ${outline.join(', ')}.`,
    [f.minutes && `Durée ${minutesLabel(f.minutes)}`, f.ratio && `cadre ${f.ratio}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()),
  ]
  return parts.filter(Boolean).map((p, i, all) => (i === all.length - 1 ? sentence(p) : p)).join(' ')
}

/** Texte du prompt d'un épisode pas encore écrit : l'idée (son résumé) s'il y en a une, sinon où écrire la saison. */
export const podcastPromptEmpty = (summary = '') => `Pas encore de prompt. ${String(summary).trim() ? `Idée : ${sentence(String(summary).trim())}` : 'Écris la saison dans l’onglet Émission.'} Le prompt est écrit avec l’épisode.`

/**
 * Note en pied de la liste des épisodes : ceux qui restent à écrire (« Épisodes 7 à 12 : à écrire dans l’onglet Émission »,
 * « Épisode 12 : … »), null si tout est écrit.
 */
export function episodesTodoText(written, total) {
  if (!(total > written)) return null
  const from = written + 1
  return `${from === total ? `Épisode ${total}` : `Épisodes ${from} à ${total}`} : à écrire dans l’onglet Émission`
}
