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
 * { concept ≤ 600, format: { episodes, seconds, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   hosts: [{ id, name ≤ 40, voice ≤ 40 }] (exactement 2), studio (plateau d'examples.js), subtitles (sous-titres incrustés de
 *   PODCAST.subtitles, « Aucun » par défaut comme la maquette), options: { id: booléen } (20 au plus),
 *   exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (24 au plus ; vide : saison pas encore écrite) } ;
 *   le nom de l'émission est le `title` de la production (80 au plus).
 */
import { CLIP_SECONDS, clipSeconds } from '@studio/catalog/episodes'
import { PODCAST } from '../components/project/examples.js'
import { initials } from './projectKit.js'
import { MAX_DATA_BYTES, dataBytes, flags, ids, isObject, normalizeTitle, oneOf, sameOutline, text } from './productionShape.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle, text }

/** Longueurs maximales (attribut maxLength des champs, mêmes bornes que l'API). */
export const PODCAST_LIMITS = {
  title: 80, concept: 600, outline: 8, segmentId: 24, segmentTitle: 60, segmentDuration: 12, hostName: 40, hostVoice: 40, options: 20, exports: 10,
  season: 24, episodeTitle: 70, episodeSummary: 220,
}
/** Choix du format : nombre d'épisodes, durée d'un épisode (`seconds`, voir clipSeconds), cadre. Défauts : 12, 45 s, 16:9. */
export const PODCAST_FORMAT = { episodes: [6, 8, 10, 12, 20, 24], seconds: CLIP_SECONDS, ratio: ['16:9', '9:16'] }
export const PODCAST_FORMAT_DEFAULT = { episodes: 12, seconds: 45, ratio: '16:9' }
/** Plateaux : ceux du podcast d'exemple, le premier par défaut (l'API garde la même liste). */
export const PODCAST_STUDIOS = PODCAST.studios.map((s) => s.id)
/** Sous-titres incrustés : ceux du podcast d'exemple, « Aucun » par défaut (l'API garde la même liste et le même défaut). */
export const PODCAST_SUBTITLES = PODCAST.subtitles.options.map((o) => o.id)
export const PODCAST_SUBTITLES_DEFAULT = PODCAST.subtitles.value
// Déroulé par défaut : les libellés du podcast d'exemple, sous des identifiants fixes (les mêmes que l'API).
const OUTLINE_IDS = ['the', 'sujet', 'question', 'fin']
export const PODCAST_OUTLINE = PODCAST.concept.outline.map((o, i) => ({ id: OUTLINE_IDS[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
// Le même du temps des épisodes de plusieurs minutes : jamais retouché, il devient celui d'aujourd'hui (comme l'API).
const LONG_OUTLINE = ['0:40', '≈ 3 min', '1 min', '30 s'].map((duration, i) => ({ ...PODCAST_OUTLINE[i], duration }))
export const PODCAST_HOSTS = [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }]
/**
 * Données d'un podcast, normalisées comme par l'API : types forcés, longueurs bornées, champs inconnus retirés, défauts remplis.
 * Un déroulé absent (pas une liste) prend celui par défaut ; une liste vide reste vide. Animateurs manquants complétés, en trop retirés.
 * Saison absente (pas une liste) : vide, pas encore écrite. normalizePodcast() → le podcast vide (état initial d'une production pas encore enregistrée).
 */
export function normalizePodcast(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  const given = Array.isArray(d.outline)
    ? ids(d.outline.filter(isObject).slice(0, 8).map((o) => ({ id: o.id, title: text(o.title, 60), duration: text(o.duration, 12) })), 24, (i) => `o${i + 1}`)
    : null
  const outline = given && !sameOutline(given, LONG_OUTLINE) ? given : PODCAST_OUTLINE.map((o) => ({ ...o }))
  const duo = Array.isArray(d.hosts) ? d.hosts.filter(isObject).slice(0, 2) : []
  const hosts = ids(PODCAST_HOSTS.map((def, i) => (duo[i] ? { id: duo[i].id, name: text(duo[i].name, 40), voice: text(duo[i].voice, 40) } : { ...def })), 24, (i) => PODCAST_HOSTS[i].id)
  const season = Array.isArray(d.season)
    ? ids(d.season.filter(isObject).slice(0, 24).map((e) => ({ id: e.id, title: text(e.title, 70), summary: text(e.summary, 220) })), 24, (i) => `ep${i + 1}`)
    : []
  return {
    concept: text(d.concept, 600, { lines: true }),
    format: { episodes: oneOf(f.episodes, PODCAST_FORMAT.episodes, 12), seconds: clipSeconds(f.seconds, 'podcast'), ratio: oneOf(f.ratio, PODCAST_FORMAT.ratio, '16:9') },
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

/** Libellés des choix de format : « 12 épisodes », « 16:9 · YouTube ». */
export const episodesLabel = (n) => `${n} épisodes`
export const RATIO_LABELS = { '16:9': '16:9 · YouTube', '9:16': '9:16 · Shorts' }

const HOST_COLORS = [{ color: '#ff5a1f', ink: '#3a1456' }, { color: '#2b3bff', ink: '#ffffff' }] // couleurs du contenu, fixes dans les deux thèmes
/** Cartes des deux animateurs : « Animateur 1 » et « À décrire » tant qu'ils n'ont ni nom ni voix. */
export const hostTiles = (hosts = []) => hosts.map((h, i) => ({
  id: h.id, name: h.name.trim() || `Animateur ${i + 1}`, voice: h.voice.trim() || 'à décrire', initials: initials(h.name) || `${i + 1}`, ...HOST_COLORS[i % 2],
}))
/** Nom affiché de l'émission ; son plateau, le premier par défaut. */
export const showName = (title) => String(title ?? '').trim() || 'Ton émission'
export const podcastStudio = (id) => PODCAST.studios.find((s) => s.id === id) ?? PODCAST.studios[0]
/** Vignette d'un épisode prêt (CSS `background`) : la photo du plateau, assombrie en bas sous le titre, sur le dégradé du plateau. */
export const studioThumb = (id) => {
  const s = podcastStudio(id)
  return `linear-gradient(transparent 25%, rgba(18,10,26,.8)), url("${s.mini}") center/cover no-repeat, ${s.swatch}`
}
