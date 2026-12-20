/**
 * Données d'un conte animé (`kind: 'conte'`, voir lib/productions.js) : un recueil de contes d'Afrique de l'Ouest racontés par la voix
 * d'un conteur sur des illustrations, pour les enfants et les familles. La même forme que la série faceless (lib/facelessData.js), dont
 * il reprend la fabrique `narratedShape` et les briques d'affichage ; seuls les listes, les défauts et les mots changent. Pur (ni React
 * ni DOM) : testé sous Node (test/conteData.test.js).
 *
 * `normalizeConte` est une copie de celle de l'API (apps/api/src/productions.js), voulue : les deux doivent rester d'accord, à l'octet
 * près (le test les compare quand l'API est dans le même dépôt).
 *
 * { concept ≤ 600, format: { episodes, minutes, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   narrator: { name ≤ 40 (ancien prénom : gardé, plus saisi ni affiché), voice ≤ 60, voiceId (CONTE_VOICES ou '' : George, la voix par défaut) }, style, music, subtitles,
 *   options: { id: booléen } (20 au plus), exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (20 au plus ;
 *   vide : recueil pas encore écrit) } ; le nom du recueil est le `title` de la production (80 au plus). Mêmes noms de champs que la série
 *   faceless : l'unité s'appelle « conte » à l'écran, le narrateur « conteur », mais `format.episodes`, `narrator` et `season` dans les données.
 */
import { CONTE_VOICE_DEFAULT, VOICES } from '@studio/catalog/voices'
import { CONTE } from '../components/project/examples.js'
import { seasonEpisodes } from './projectKit.js'
import { podcastChapters } from './podcastData.js'
import { oneOf } from './productionShape.js'
import { FACELESS_LIMITS, narratedExports, narratedFinishes, narratedShape, narratorTile, narratorVoice } from './facelessData.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle, shortTitle, voiceLine } from './facelessData.js'
export { minutesLabel, RATIO_LABELS } from './podcastData.js'

/** Longueurs maximales : les mêmes que la série faceless (et que l'API). */
export const CONTE_LIMITS = { ...FACELESS_LIMITS }
/** Choix du format : nombre de contes, durée d'un conte (minutes : 3 ou 5), cadre. Défauts : 10 contes de 5 min en 16:9. */
export const CONTE_FORMAT = { episodes: [6, 10, 12, 20], minutes: [3, 5], ratio: ['16:9', '9:16'] }
export const CONTE_FORMAT_DEFAULT = { episodes: 10, minutes: 5, ratio: '16:9' }
/** Styles des illustrations, musiques et sous-titres : ceux du recueil d'exemple (CONTE), le premier par défaut, sauf les sous-titres (« Jaune gras »). */
export const CONTE_STYLES = CONTE.styles.map((s) => s.id)
export const CONTE_MUSIC = CONTE.music.map((m) => m.id)
export const CONTE_SUBTITLES = CONTE.subtitles.options.map((o) => o.id)
export const CONTE_SUBTITLES_DEFAULT = CONTE.subtitles.value
// Déroulé par défaut : les libellés du recueil d'exemple, sous des identifiants fixes (les mêmes que l'API).
const OUTLINE_IDS = ['ouverture', 'personnages', 'epreuve', 'denouement', 'morale']
export const CONTE_OUTLINE = CONTE.concept.outline.map((o, i) => ({ id: OUTLINE_IDS[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
/** Voix ElevenLabs du conteur : celles du catalogue ; `narrator.voiceId` vide : CONTE_VOICE_DEFAULT (George, chaleureux). */
export const CONTE_VOICES = VOICES.map((v) => v.id)
export { CONTE_VOICE_DEFAULT }

/**
 * Données d'un conte animé, normalisées comme par l'API (voir normalizeFaceless : mêmes règles, listes et défauts du conte).
 * normalizeConte() → le recueil vide (état initial d'une production pas encore enregistrée).
 */
export const normalizeConte = narratedShape({
  limits: CONTE_LIMITS, format: CONTE_FORMAT, formatDefault: CONTE_FORMAT_DEFAULT, outline: CONTE_OUTLINE, voices: CONTE_VOICES,
  styles: CONTE_STYLES, music: CONTE_MUSIC, subtitles: CONTE_SUBTITLES, subtitlesDefault: CONTE_SUBTITLES_DEFAULT,
})

/* Affichage --------------------------------------------------------------------------------------------------------------- */

/** Style des illustrations `id` (pastille, décor du lecteur), le premier sinon. */
export const conteStyle = (id) => CONTE.styles.find((s) => s.id === id) ?? CONTE.styles[0]
/** Musique de fond `id`, la première sinon. */
export const conteMusic = (id) => CONTE.music.find((m) => m.id === id) ?? CONTE.music[0]
/** Nom affiché du recueil : son titre, « Ton recueil » tant qu'il est vide. */
export const collectionName = (title) => String(title ?? '').trim() || 'Ton recueil'

/**
 * Contes du recueil (voir lib/projectKit.js `seasonEpisodes`) : ceux qui ne sont pas encore écrits s'appellent « Conte à venir » ;
 * « 6 écrits · 4 à écrire », « + 4 contes à écrire », « Conte 3 » pour un conte écrit sans titre. `ready` : nombre de contes générés ;
 * donné, `meta` devient « 1 prêt sur 10 ».
 */
export function conteEpisodes(format, shown = 6, season = [], { ready } = {}) {
  const n = oneOf(format?.episodes, CONTE_FORMAT.episodes, CONTE_FORMAT_DEFAULT.episodes)
  return seasonEpisodes(n, shown, season, { todoTitle: 'Conte à venir', unit: CONTE.unit, ready })
}

/** Note en pied de la liste des contes : ceux qui restent à écrire (« Contes 7 à 10 : à écrire dans l’onglet Recueil »), null si tout est écrit. */
export function conteTodoText(written, total) {
  if (!(total > written)) return null
  const from = written + 1
  return `${from === total ? `Conte ${total}` : `Contes ${from} à ${total}`} : à écrire dans l’onglet Recueil`
}

/** Chapitres d'un conte déduits du déroulé (comme le podcast) : le déroulé par défaut donne 0:00, 0:20, 1:20, 3:50, 4:50. */
export const conteChapters = (outline = []) => podcastChapters(outline)

/** La voix ElevenLabs du conteur (entrée de VOICES) : celle choisie si elle est connue, sinon George (CONTE_VOICE_DEFAULT). */
export const conteNarratorVoice = (voiceId) => narratorVoice(voiceId, CONTE_VOICE_DEFAULT)
/** Tuile du conteur (VoiceList, voir narratorTile) : « Conteur », « … du conteur », George par défaut. */
export const conteNarratorTile = (narrator, opts = {}) => narratorTile(narrator, { ...opts, label: 'Conteur', fallback: 'du conteur', voiceDefault: CONTE_VOICE_DEFAULT })

/** « Habillage » (OptionList) : cochés par défaut (sauf le logo, PRO) tant que l'utilisateur n'y a pas touché. */
export const conteFinishes = (data) => narratedFinishes(CONTE, data)
/** Exports (ExportList), cochés selon les choix enregistrés ; YouTube en 1080 × 1920 si le recueil est vertical. */
export const conteExports = (data) => narratedExports(CONTE, data)
