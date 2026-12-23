/**
 * Données d'une production faceless (`kind: 'faceless'`, voir lib/productions.js) : une série de vidéos en voix off, sans visage à
 * l'écran. Forme, défauts, normalisation et petits calculs d'affichage. Pur (ni React ni DOM) : testé sous Node (test/facelessData.test.js).
 *
 * `normalizeFaceless` est une copie de celle de l'API (apps/api/src/productions.js), voulue, comme celles du podcast et de la série
 * (lib/podcastData.js, lib/dramaData.js) ; ses briques sont dans lib/productionShape.js. Les deux doivent rester d'accord, à l'octet
 * près : le test les compare quand l'API est dans le même dépôt. Elle ne rogne ni ne met en forme le texte : l'enregistrement suit la
 * frappe sans déplacer le curseur. Elle sort de la fabrique `narratedShape`, que partage l’animation (lib/conteData.js), comme
 * `narratorTile`, `narratedFinishes` et `narratedExports`.
 *
 * { concept ≤ 600, format: { episodes, minutes, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 *   narrator: { name ≤ 40 (ancien prénom : gardé, plus saisi ni affiché), voice ≤ 60, voiceId (FACELESS_VOICES ou '' : Brian, la voix par défaut) }, style, music, subtitles, options: { id: booléen } (20 au plus), exports: { id: booléen }
 *   (10 au plus), season: [{ id, title ≤ 70, summary ≤ 220 }] (20 au plus ; vide : série pas encore écrite) } ;
 *   le nom de la série est le `title` de la production (80 au plus). Mêmes noms de champs que le podcast : l'unité s'appelle « vidéo »
 *   à l'écran, mais `format.episodes` et `season` dans les données.
 */
import { EPISODE_FILES_MAX } from '@studio/catalog/episodes'
import { BRIEF_CHARS } from '@studio/catalog/text'
import { FACELESS_VOICE_DEFAULT, VOICES } from '@studio/catalog/voices'
import { FACELESS } from '../components/project/examples.js'
import { podcastChapters } from './podcastData.js'
import { MAX_DATA_BYTES, dataBytes, flags, ids, isObject, normalizeTitle, oneOf, text } from './productionShape.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle }
export { minutesLabel, RATIO_LABELS } from './podcastData.js'

const FILE_ID = /^[\w:.-]{1,80}$/
/** Fichiers joints à une vidéo : identifiants valides, sans doublon, `max` au plus (comme l'API). */
const fileIds = (v, max) => [...new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && FILE_ID.test(x)) : [])].slice(0, max)

/** Longueurs maximales (attribut maxLength des champs, mêmes bornes que l'API). */
export const FACELESS_LIMITS = {
  title: 80, concept: 600, outline: 8, segmentTitle: 60, segmentDuration: 12, narratorName: 40, narratorVoice: 60, options: 20, exports: 10,
  season: 20, episodeTitle: 70, episodeSummary: BRIEF_CHARS, files: EPISODE_FILES_MAX,
}
/** Choix du format : nombre de vidéos, durée d'une vidéo (minutes), cadre. Défauts : 20, 8, 16:9 (ceux de la maquette). */
export const FACELESS_FORMAT = { episodes: [6, 10, 12, 20], minutes: [3, 5, 8, 10], ratio: ['16:9', '9:16'] }
export const FACELESS_FORMAT_DEFAULT = { episodes: 20, minutes: 8, ratio: '16:9' }
/**
 * Styles visuels, musiques et sous-titres : ceux de la série d'exemple, le premier par défaut, sauf les sous-titres : « Jaune gras »
 * (FACELESS.subtitles.value), comme la maquette (l'API garde les mêmes listes et le même défaut).
 */
export const FACELESS_STYLES = FACELESS.styles.map((s) => s.id)
export const FACELESS_MUSIC = FACELESS.music.map((m) => m.id)
export const FACELESS_SUBTITLES = FACELESS.subtitles.options.map((o) => o.id)
export const FACELESS_SUBTITLES_DEFAULT = FACELESS.subtitles.value
// Déroulé par défaut : les libellés de la série d'exemple, sous des identifiants fixes (les mêmes que l'API).
const OUTLINE_IDS = ['accroche', 'contexte', 'recit', 'lecon']
export const FACELESS_OUTLINE = FACELESS.concept.outline.map((o, i) => ({ id: OUTLINE_IDS[i] ?? `o${i + 1}`, title: o.title, duration: o.meta ?? '' }))
/**
 * Voix ElevenLabs du narrateur (vidéos « Images + voix off ») : les voix prêtes à l'emploi du catalogue (@studio/catalog/voices) ;
 * `narrator.voiceId` vide : FACELESS_VOICE_DEFAULT (Brian). Les mêmes que l'API.
 */
export const FACELESS_VOICES = VOICES.map((v) => v.id)
export { FACELESS_VOICE_DEFAULT }

/**
 * Fabrique du normaliseur d'une production racontée en voix off (série faceless, animation : même forme, autres listes et défauts).
 * `cfg` : { limits (comme FACELESS_LIMITS), format, formatDefault, outline (déroulé par défaut), voices, styles, music, subtitles,
 * subtitlesDefault, recits? }. Style et musique : le premier de leur liste par défaut. Rend la fonction `(v) => données`, voir normalizeFaceless.
 * `recits` (animation seulement) : { récit: déroulé par défaut }, le premier par défaut ; la forme a alors une clé `recit` de plus, en
 * dernier, et le déroulé par défaut suit le récit : absent, ou resté celui par défaut d'un autre récit, il devient celui du récit
 * choisi. Sans `recits` (faceless), ni clé ni changement.
 */
export function narratedShape({ limits: L, format: F, formatDefault: D, outline: O, voices, styles, music, subtitles, subtitlesDefault, recits: R }) {
  const recits = R ? Object.keys(R) : null
  return (v) => {
    const d = isObject(v) ? v : {}
    const f = isObject(d.format) ? d.format : {}
    const list = (x, max) => (Array.isArray(x) ? x.filter(isObject).slice(0, max) : [])
    const recit = recits ? oneOf(d.recit, recits, recits[0]) : null
    const def = recit ? R[recit] : O
    const given = Array.isArray(d.outline)
      ? ids(d.outline.filter(isObject).slice(0, L.outline).map((o) => ({ id: o.id, title: text(o.title, L.segmentTitle), duration: text(o.duration, L.segmentDuration) })), 24, (i) => `o${i + 1}`)
      : null
    const outline = given && !(recit && recits.some((r) => r !== recit && sameOutline(given, R[r]))) ? given : def.map((o) => ({ ...o }))
    const n = isObject(d.narrator) ? d.narrator : {}
    const shape = {
      concept: text(d.concept, L.concept, { lines: true }),
      format: {
        episodes: oneOf(f.episodes, F.episodes, D.episodes),
        minutes: oneOf(f.minutes, F.minutes, D.minutes),
        ratio: oneOf(f.ratio, F.ratio, D.ratio),
      },
      outline,
      narrator: { name: text(n.name, L.narratorName), voice: text(n.voice, L.narratorVoice), voiceId: oneOf(n.voiceId, voices, '') },
      style: oneOf(d.style, styles, styles[0]),
      music: oneOf(d.music, music, music[0]),
      subtitles: oneOf(d.subtitles, subtitles, subtitlesDefault),
      options: flags(d.options, L.options),
      exports: flags(d.exports, L.exports),
      season: ids(list(d.season, L.season).map((e) => {
        // `files` : seulement si le format en prend (faceless) et s'il y en a. La demande (`summary`) y tient alors sur plusieurs lignes.
        const files = L.files ? fileIds(e.files, L.files) : []
        return { id: e.id, title: text(e.title, L.episodeTitle), summary: text(e.summary, L.episodeSummary, { lines: Boolean(L.files) }), ...(files.length ? { files } : {}) }
      }), 24, (i) => `ep${i + 1}`),
    }
    return recit ? { ...shape, recit } : shape
  }
}
/** Deux déroulés identiques : mêmes lignes, dans le même ordre (identifiant, titre et durée). */
export const sameOutline = (a, b) => a.length === b.length && a.every((o, i) => o.id === b[i].id && o.title === b[i].title && o.duration === b[i].duration)

/**
 * Données d'une série faceless, normalisées comme par l'API : types forcés, longueurs bornées, champs inconnus retirés, défauts remplis.
 * Un déroulé absent (pas une liste) prend celui par défaut ; une liste vide reste vide. Un narrateur absent est vide. Saison absente :
 * vide, pas encore écrite. normalizeFaceless() → la série vide (état initial d'une production pas encore enregistrée).
 */
export const normalizeFaceless = narratedShape({
  limits: FACELESS_LIMITS, format: FACELESS_FORMAT, formatDefault: FACELESS_FORMAT_DEFAULT, outline: FACELESS_OUTLINE, voices: FACELESS_VOICES,
  styles: FACELESS_STYLES, music: FACELESS_MUSIC, subtitles: FACELESS_SUBTITLES, subtitlesDefault: FACELESS_SUBTITLES_DEFAULT,
})

/* Affichage --------------------------------------------------------------------------------------------------------------- */

/** Style visuel `id` (pastille, décor du lecteur), le premier sinon. */
export const facelessStyle = (id) => FACELESS.styles.find((s) => s.id === id) ?? FACELESS.styles[0]
/** Musique de fond `id`, la première sinon. */
export const facelessMusic = (id) => FACELESS.music.find((m) => m.id === id) ?? FACELESS.music[0]
/** Nom affiché de la série : son titre, « Ta série » tant qu'il est vide. */
export const seriesName = (title) => String(title ?? '').trim() || 'Ta série'

/**
 * Titre court d'une vidéo, pour sa vignette prête (« MANSA MUSA » dans la maquette, en capitales par la feuille de style) : ce qui
 * précède la première virgule, le premier deux-points ou tiret (« Mansa Musa, l’homme le plus riche… » → « Mansa Musa »), sinon le titre.
 */
export const shortTitle = (title) => String(title ?? '').split(/\s*(?:[,:;(]|\s[–—-]\s)/)[0].trim() || String(title ?? '').trim()

/** Chapitres d'une vidéo déduits du déroulé (comme le podcast) : le déroulé par défaut donne 0:00, 0:30, 2:00, 7:00. */
export const facelessChapters = (outline = []) => podcastChapters(outline)

/**
 * La voix ElevenLabs du narrateur (entrée de VOICES) : celle choisie si elle est connue, sinon `def`, la voix par défaut (Brian,
 * FACELESS_VOICE_DEFAULT ; George pour le narrateur d'une animation).
 */
export const narratorVoice = (voiceId, def = FACELESS_VOICE_DEFAULT) => VOICES.find((v) => v.id === voiceId) ?? VOICES.find((v) => v.id === def)
/** « Brian · grave, profond » : nom et caractère d'une voix ElevenLabs (VoiceList ajoute « Voix » devant). */
export const voiceLine = (v) => `${v.label} · ${v.trait.charAt(0).toLowerCase()}${v.trait.slice(1)}`

/**
 * Tuile du narrateur (VoiceList) : « @Narrateur » et sa voix : celle d'ElevenLabs choisie (« Brian · grave, profond », Brian par
 * défaut, `voiceId` : son identifiant) pour les vidéos « Images + voix off » (`engine` 'stills', par défaut) ; pour les clips vidéo
 * animés (`engine` 'clips'), la voix décrite (« à décrire » tant qu'elle est vide), que suit le modèle vidéo. `whose` pour les
 * libellés des boutons : « Écouter la voix du narrateur ». `label`, `fallback` et `voiceDefault` : le nom de la tuile, son `whose` et
 * la voix par défaut (« Narrateur », « du narrateur », George d'une animation). L'ancien prénom du narrateur (`name`) n'est plus affiché.
 */
export function narratorTile(narrator, { engine = 'stills', label = 'Narrateur', fallback = 'du narrateur', voiceDefault = FACELESS_VOICE_DEFAULT } = {}) {
  const tile = { id: 'narrator', name: label, whose: fallback }
  if (engine === 'clips') {
    const voice = String(narrator?.voice ?? '').trim()
    return { ...tile, voice: voice || 'à décrire' }
  }
  const v = narratorVoice(narrator?.voiceId, voiceDefault)
  return { ...tile, voice: voiceLine(v), voiceId: v.id }
}

const has = (o, k) => o != null && Object.hasOwn(o, k)

/** « Habillage » (OptionList) du kit `kit` (FACELESS, CONTE) : cochés par défaut (sauf le logo, PRO) tant que l'utilisateur n'y a pas touché. */
export const narratedFinishes = (kit, data) => kit.finishes.map((f) => ({ ...f, checked: has(data?.options, f.id) ? data.options[f.id] : Boolean(f.on) }))
export const facelessFinishes = (data) => narratedFinishes(FACELESS, data)

/** Exports (ExportList) du kit `kit`, cochés selon les choix enregistrés ; YouTube en 1080 × 1920 si la production est verticale. */
export function narratedExports(kit, data) {
  const tall = data?.format?.ratio === '9:16'
  return kit.exports.map((x) => {
    const item = tall && x.id === 'youtube' ? { ...x, meta: '1080 × 1920' } : { ...x }
    return has(data?.exports, x.id) ? { ...item, checked: data.exports[x.id] } : item
  })
}
export const facelessExports = (data) => narratedExports(FACELESS, data)
