/**
 * Données d'une animation (`kind: 'conte'`, « Animation » à l'écran, voir lib/productions.js) : une série d'épisodes animés racontés
 * en voix off par un narrateur sur des illustrations. La même forme que la série faceless (lib/facelessData.js), dont elle reprend la
 * fabrique `narratedShape` et les briques d'affichage ; seuls les listes, les défauts et les mots changent, plus le style de récit
 * (`recit` : « Conte » par défaut, ou « Libre »). Pur (ni React ni DOM) : testé sous Node (test/conteData.test.js).
 *
 * `normalizeConte` est une copie de celle de l'API (apps/api/src/productions.js), voulue : les deux doivent rester d'accord, à l'octet
 * près (le test les compare quand l'API est dans le même dépôt).
 *
 * { concept ≤ 600, format: { episodes, minutes, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   narrator: { name ≤ 40 (ancien prénom : gardé, plus saisi ni affiché), voice ≤ 60, voiceId (CONTE_VOICES ou '' : George, la voix par défaut) }, style, music, subtitles,
 *   options: { id: booléen } (20 au plus), exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (20 au plus ;
 *   vide : série pas encore écrite), recit ('conte' ou 'libre', 'conte' par défaut) } ; le nom de la série est le `title` de la
 *   production (80 au plus). Mêmes noms de champs que la série faceless : l'unité s'appelle « épisode » à l'écran.
 */
import { CONTE_VOICE_DEFAULT, VOICES } from '@studio/catalog/voices'
import { CONTE } from '../components/project/examples.js'
import { podcastChapters } from './podcastData.js'
import { FACELESS_LIMITS, narratedExports, narratedFinishes, narratedShape, narratorTile, narratorVoice } from './facelessData.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle, shortTitle, voiceLine } from './facelessData.js'
export { minutesLabel, RATIO_LABELS } from './podcastData.js'

/** Longueurs maximales : les mêmes que la série faceless (et que l'API). */
// Sans les fichiers joints ni la demande longue de la vidéo faceless (ses deux seules différences) : une idée d'une ligne, 220 au plus.
const { files: _files, ...SHARED } = FACELESS_LIMITS
export const CONTE_LIMITS = { ...SHARED, episodeSummary: 220 }
/** Choix du format : nombre d'épisodes, durée d'un épisode (minutes : 3 ou 5), cadre. Défauts : 10 épisodes de 5 min en 16:9. */
export const CONTE_FORMAT = { episodes: [6, 10, 12, 20], minutes: [3, 5], ratio: ['16:9', '9:16'] }
export const CONTE_FORMAT_DEFAULT = { episodes: 10, minutes: 5, ratio: '16:9' }
/** Styles des illustrations, musiques et sous-titres : ceux de la série d'exemple (CONTE), le premier par défaut, sauf les sous-titres (« Jaune gras »). */
export const CONTE_STYLES = CONTE.styles.map((s) => s.id)
export const CONTE_MUSIC = CONTE.music.map((m) => m.id)
export const CONTE_SUBTITLES = CONTE.subtitles.options.map((o) => o.id)
export const CONTE_SUBTITLES_DEFAULT = CONTE.subtitles.value
// Déroulés par défaut : les libellés de la série d'exemple, sous des identifiants fixes (les mêmes que l'API), un par récit.
const OUTLINE_IDS = ['ouverture', 'personnages', 'epreuve', 'denouement', 'morale']
const LIBRE_IDS = ['ouverture', 'personnage', 'probleme', 'tournant', 'fin']
const outlineOf = (items, keys) => items.map((o, i) => ({ id: keys[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
export const CONTE_OUTLINE = outlineOf(CONTE.concept.outline, OUTLINE_IDS)
export const LIBRE_OUTLINE = outlineOf(CONTE.concept.outlineLibre, LIBRE_IDS)
/**
 * Styles de récit (`recit`) et leur déroulé par défaut : « Conte » (un conteur, « Il était une fois », une morale ; par défaut, celui
 * des séries d'avant) ou « Libre » (une histoire racontée par un narrateur). Les mêmes que l'API.
 */
export const NARRATED_RECITS = { conte: CONTE_OUTLINE, libre: LIBRE_OUTLINE }
export const CONTE_RECITS = Object.keys(NARRATED_RECITS)
/** Voix ElevenLabs du narrateur : celles du catalogue ; `narrator.voiceId` vide : CONTE_VOICE_DEFAULT (George, chaleureux). */
export const CONTE_VOICES = VOICES.map((v) => v.id)
export { CONTE_VOICE_DEFAULT }

/**
 * Données d'une animation, normalisées comme par l'API (voir normalizeFaceless : mêmes règles, listes et défauts de l'animation, plus
 * `recit` ; le déroulé par défaut suit le récit, voir narratedShape). normalizeConte() → la série vide (état initial d'une production
 * pas encore enregistrée).
 */
export const normalizeConte = narratedShape({
  limits: CONTE_LIMITS, format: CONTE_FORMAT, formatDefault: CONTE_FORMAT_DEFAULT, outline: CONTE_OUTLINE, voices: CONTE_VOICES,
  styles: CONTE_STYLES, music: CONTE_MUSIC, subtitles: CONTE_SUBTITLES, subtitlesDefault: CONTE_SUBTITLES_DEFAULT, recits: NARRATED_RECITS,
})
/** Les données avec le récit `recit` : le déroulé par défaut de l'ancien récit, jamais retouché, devient celui du nouveau. */
export const withRecit = (data, recit) => normalizeConte({ ...data, recit })

/* Affichage --------------------------------------------------------------------------------------------------------------- */

/** Style des illustrations `id` (pastille, décor du lecteur), le premier sinon. */
export const conteStyle = (id) => CONTE.styles.find((s) => s.id === id) ?? CONTE.styles[0]
/** Musique de fond `id`, la première sinon. */
export const conteMusic = (id) => CONTE.music.find((m) => m.id === id) ?? CONTE.music[0]
/** Nom affiché de la série : son titre, « Ta série » tant qu'il est vide. */
export const collectionName = (title) => String(title ?? '').trim() || 'Ta série'

/** Chapitres d'un épisode déduits du déroulé (comme le podcast) : le déroulé par défaut donne 0:00, 0:20, 1:20, 3:50, 4:50. */
export const conteChapters = (outline = []) => podcastChapters(outline)

/** La voix ElevenLabs du narrateur (entrée de VOICES) : celle choisie si elle est connue, sinon George (CONTE_VOICE_DEFAULT). */
export const conteNarratorVoice = (voiceId) => narratorVoice(voiceId, CONTE_VOICE_DEFAULT)
/** Tuile du narrateur (VoiceList, voir narratorTile) : « Narrateur », « … du narrateur », George par défaut. */
export const conteNarratorTile = (narrator, opts = {}) => narratorTile(narrator, { ...opts, label: 'Narrateur', fallback: 'du narrateur', voiceDefault: CONTE_VOICE_DEFAULT })

/** « Habillage » (OptionList) : cochés par défaut (sauf le logo, PRO) tant que l'utilisateur n'y a pas touché. */
export const conteFinishes = (data) => narratedFinishes(CONTE, data)
/** Exports (ExportList), cochés selon les choix enregistrés ; YouTube en 1080 × 1920 si la série est verticale. */
export const conteExports = (data) => narratedExports(CONTE, data)
