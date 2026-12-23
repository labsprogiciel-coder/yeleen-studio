/**
 * Données d'une production série courte (`kind: 'drama'`, voir lib/productions.js) : forme, défauts, normalisation et petits calculs
 * d'affichage. Pur (ni React ni DOM) : testé sous Node (test/dramaData.test.js).
 *
 * `normalizeDrama` est une copie de celle de l'API (apps/api/src/productions.js), voulue, comme celle du podcast (lib/podcastData.js) ;
 * ses briques sont dans lib/productionShape.js. Les deux doivent rester d'accord, à l'octet près : le test les compare quand l'API est
 * dans le même dépôt. Elle ne rogne ni ne met en forme le texte : l'enregistrement suit la frappe sans déplacer le curseur.
 *
 * { concept (le pitch) ≤ 600, format: { ratio, episodes, seconds }, cast: [{ id, name ≤ 40, role ≤ 50 }] (12 au plus),
 *   sets: [{ id, name ≤ 40, desc ≤ 60 }] (6 au plus), subtitles ('' : défaut du cadre), options: { id: booléen } (20 au plus),
 *   exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 60, summary ≤ 200 }] (30 au plus ; vide : saison pas encore écrite) } ;
 *   le nom de la série est le `title` de la production (80 au plus).
 */
import { DRAMA } from '../components/project/examples.js'
import { initials } from './projectKit.js'
import { MAX_DATA_BYTES, dataBytes, flags, ids, isObject, normalizeTitle, oneOf, text } from './productionShape.js'

export { MAX_DATA_BYTES, dataBytes, normalizeTitle }

/** Longueurs maximales (attribut maxLength des champs, mêmes bornes que l'API). */
export const DRAMA_LIMITS = {
  title: 80, concept: 600, cast: 12, sets: 6, name: 40, role: 50, setDesc: 60, options: 20, exports: 10, season: 30, episodeTitle: 60, episodeSummary: 200,
}
/** Choix du format : cadre (bascule en haut du panneau), nombre d'épisodes, durée d'un épisode (secondes). Défauts : 9:16, 30, 60. */
export const DRAMA_FORMAT = { ratio: ['9:16', '16:9'], episodes: [6, 10, 20, 30], seconds: [30, 45, 60, 90] }
export const DRAMA_FORMAT_DEFAULT = { ratio: '9:16', episodes: 30, seconds: 60 }
/** Sous-titres incrustés : ceux de la série d'exemple (l'API garde la même liste) ; '' : le défaut du cadre. */
export const DRAMA_SUBTITLES = DRAMA.subtitles.options.map((o) => o.id)

const list = (x, max) => (Array.isArray(x) ? x.filter(isObject).slice(0, max) : [])

/**
 * Données d'une série, normalisées comme par l'API : types forcés, longueurs bornées, champs inconnus retirés, défauts remplis.
 * Personnages et décors absents (pas une liste) : aucun. Saison absente : vide, pas encore écrite. normalizeDrama() → la série vide
 * (état initial d'une production pas encore enregistrée).
 */
export function normalizeDrama(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  const L = DRAMA_LIMITS
  return {
    concept: text(d.concept, L.concept, { lines: true }),
    format: {
      ratio: oneOf(f.ratio, DRAMA_FORMAT.ratio, DRAMA_FORMAT_DEFAULT.ratio),
      episodes: oneOf(f.episodes, DRAMA_FORMAT.episodes, DRAMA_FORMAT_DEFAULT.episodes),
      seconds: oneOf(f.seconds, DRAMA_FORMAT.seconds, DRAMA_FORMAT_DEFAULT.seconds),
    },
    cast: ids(list(d.cast, L.cast).map((c) => ({ id: c.id, name: text(c.name, L.name), role: text(c.role, L.role) })), 24, (i) => `perso-${i + 1}`),
    sets: ids(list(d.sets, L.sets).map((s) => ({ id: s.id, name: text(s.name, L.name), desc: text(s.desc, L.setDesc) })), 24, (i) => `decor-${i + 1}`),
    subtitles: oneOf(d.subtitles, DRAMA_SUBTITLES, ''),
    options: flags(d.options, L.options),
    exports: flags(d.exports, L.exports),
    season: ids(list(d.season, L.season).map((e) => ({ id: e.id, title: text(e.title, L.episodeTitle), summary: text(e.summary, L.episodeSummary) })), 24, (i) => `ep${i + 1}`),
  }
}

/* Affichage --------------------------------------------------------------------------------------------------------------- */

/** Le cadre `ratio` et ce qui en dépend (libellé, nom), voir DRAMA.formats ; 9:16 sinon. */
export const dramaFormat = (ratio) => DRAMA.formats.find((f) => f.id === ratio) ?? DRAMA.formats.find((f) => f.id === DRAMA_FORMAT_DEFAULT.ratio)

// Nom affiché d'un personnage ou d'un décor sans nom : « Personnage 3 », « Décor 2 ».
const unnamed = (noun, i) => `${noun} ${i + 1}`

/**
 * Tuiles des personnages : initiales sur la couleur du personnage (DRAMA.castColors, dans l'ordre). Deux personnages aux
 * mêmes initiales d'une lettre (Diop et Doumbia) prennent les deux premières lettres de leur nom (« Di », « Do »). Sans nom :
 * « Personnage n », « ? » en initiales.
 */
export function castTiles(cast = []) {
  const first = cast.map((c) => initials(c.name))
  const count = first.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())
  return cast.map((c, i) => {
    const name = c.name.trim()
    const letters = [...name.replace(/[^\p{L}\p{N}]/gu, '')]
    const ini = !first[i] ? '?' : first[i].length === 1 && count.get(first[i]) > 1 && letters.length > 1 ? `${letters[0].toUpperCase()}${letters[1].toLowerCase()}` : first[i]
    return { id: c.id, name: name || unnamed('Personnage', i), label: name ? undefined : unnamed('Personnage', i), initials: ini, ...DRAMA.castColors[i % DRAMA.castColors.length] }
  })
}

/** Nom affiché de la série. */
export const seriesName = (title) => String(title ?? '').trim() || 'Ta série'

/** Identifiant d'un personnage ou d'un décor ajouté : « perso-9 », le premier libre. */
export function freeId(prefix, items) {
  const taken = new Set(items.map((it) => it.id))
  let k = items.length + 1
  while (taken.has(`${prefix}-${k}`)) k++
  return `${prefix}-${k}`
}

/** Tuiles des décors : un dégradé par décor (DRAMA.setSwatches, dans l'ordre), sans initiales, texte blanc. */
export const setTiles = (sets = []) => sets.map((s, i) => ({
  id: s.id, name: s.name.trim() || unnamed('Décor', i), label: s.name.trim() ? undefined : unnamed('Décor', i), initials: '',
  color: DRAMA.setSwatches[i % DRAMA.setSwatches.length], ink: '#ffffff',
}))
