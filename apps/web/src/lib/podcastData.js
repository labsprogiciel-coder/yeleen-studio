/**
 * Données d'une production podcast (`kind: 'podcast'`, voir lib/productions.js) : forme, défauts, normalisation et petits calculs
 * d'affichage. Pur (ni React ni DOM) : testé sous Node (test/podcastData.test.js).
 *
 * `normalizePodcast` est une copie de celle de l'API (apps/api/src/productions.js), voulue : pas de paquet partagé entre le site et
 * le Worker (ses briques, communes à tous les `kind` : lib/productionShape.js). Les deux doivent rester d'accord, à l'octet près : le
 * test les compare quand l'API est dans le même dépôt.
 * Le site s'en sert pour l'état initial d'un podcast neuf, pour relire ce qui vient du serveur ou du stockage local, et dans le
 * repli simulé (sans API). Elle ne rogne ni ne met en forme le texte : l'enregistrement suit la frappe sans déplacer le curseur.
 *
 * { concept ≤ 600, format: { episodes, minutes, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   hosts: [{ id, name ≤ 40, voice ≤ 40 }] (exactement 2), studio (plateau d'examples.js), subtitles (sous-titres incrustés de
 *   PODCAST.subtitles, « Aucun » par défaut comme la maquette), options: { id: booléen } (20 au plus),
 *   exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (24 au plus ; vide : saison pas encore écrite) } ;
 *   le nom de l'émission est le `title` de la production (80 au plus).
 */
import { PODCAST } from '../components/project/examples.js'
import { initials, mentionOf, seasonEpisodes } from './projectKit.js'
import { MAX_DATA_BYTES, dataBytes, flags, ids, isObject, normalizeTitle, oneOf, text } from './productionShape.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle, text }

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
/** Sous-titres incrustés : ceux du podcast d'exemple, « Aucun » par défaut (l'API garde la même liste et le même défaut). */
export const PODCAST_SUBTITLES = PODCAST.subtitles.options.map((o) => o.id)
export const PODCAST_SUBTITLES_DEFAULT = PODCAST.subtitles.value
// Déroulé par défaut : les libellés du podcast d'exemple, sous des identifiants fixes (les mêmes que l'API).
const OUTLINE_IDS = ['the', 'sujet', 'question', 'fin']
export const PODCAST_OUTLINE = PODCAST.concept.outline.map((o, i) => ({ id: OUTLINE_IDS[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
export const PODCAST_HOSTS = [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }]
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
    subtitles: oneOf(d.subtitles, PODCAST_SUBTITLES, PODCAST_SUBTITLES_DEFAULT),
    options: flags(d.options, 20),
    exports: flags(d.exports, 10),
    season,
  }
}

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
 * `ready` (épisodes générés, facultatif) : `meta` dit alors « 1 prêt sur 12 », comme la maquette (voir `readyCount`).
 */
export function podcastEpisodes(format, shown = 12, season = [], { ready } = {}) {
  const n = oneOf(format?.episodes, PODCAST_FORMAT.episodes, PODCAST_FORMAT_DEFAULT.episodes)
  return seasonEpisodes(n, shown, season, { todoTitle: 'Sujet à venir', ready })
}

/** Habillage, première option : « Générique « Le Grin » (5 s) » avec le nom de l'émission, « Générique de l’émission (5 s) » sans nom. */
export const introLabel = (title) => {
  const name = String(title ?? '').trim()
  return name ? `Générique «\u00a0${name}\u00a0» (5\u00a0s)` : 'Générique de l’émission (5\u00a0s)'
}

/**
 * Lecteur sans vidéo, comme la maquette (texte seul, deux lignes) : l'épisode `n` pas encore écrit (« Écris la saison depuis
 * l’onglet Émission. », « Réécris… » si une saison d'une autre longueur est déjà écrite : `written` épisodes, la saison se réécrit
 * en entier), ou écrit mais pas encore généré (`isWritten`) : son script s'écrit à l'étape Épisodes (`script` : déjà écrit ?).
 */
export function podcastWaitText(n, { isWritten = false, written = 0, script = false } = {}) {
  if (isWritten) return [`Épisode ${n} pas encore généré.`, script ? 'Génère-le depuis l’onglet Épisodes.' : 'Écris son script dans l’onglet Épisodes, puis génère-le.']
  return [`Épisode ${n} pas encore écrit.`, written > 0 ? 'Réécris la saison depuis l’onglet Émission.' : 'Écris la saison depuis l’onglet Émission.']
}

/** Animateurs nommés (nom non vide), avec leurs initiales, dans l'ordre. */
export const namedHosts = (hosts = []) => hosts.filter((h) => h.name.trim()).map((h) => ({ ...h, name: h.name.trim(), initials: initials(h.name) }))

/* Prompt d'un épisode (étape Épisodes) ---------------------------------------------------------------------------------- */

/**
 * Nom d'un animateur en mention : « @Aminata », « @Mame-Coumba » (espaces et ponctuation deviennent des traits d'union, comme les
 * mentions de lib/projectKit.js), null si le nom ne fait pas une mention (vide, ou ne commence pas par une lettre : « 2Pac »).
 */
export const hostMention = mentionOf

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
