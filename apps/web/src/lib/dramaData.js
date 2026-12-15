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
import { initials, mentionNames, mentionOf, seasonEpisodes } from './projectKit.js'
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

/** Le cadre `ratio` et ce qui en dépend (libellé, exports, sous-titres par défaut, note du casting…), voir DRAMA.formats ; 9:16 sinon. */
export const dramaFormat = (ratio) => DRAMA.formats.find((f) => f.id === ratio) ?? DRAMA.formats.find((f) => f.id === DRAMA_FORMAT_DEFAULT.ratio)
export const isTall = (ratio) => dramaFormat(ratio).id === '9:16'
/** Libellés des choix de format : « 30 épisodes », « ≈ 60 s » (espaces insécables : « ≈ 60 s » ne se coupe pas en fin de ligne). */
export const secondsLabel = (s) => `≈\u00a0${s}\u00a0s`

/**
 * Épisodes de la saison (voir lib/projectKit.js `seasonEpisodes`) ; ceux qui ne sont pas encore écrits s'appellent « Suite à venir ».
 * `ready` : nombre d'épisodes générés (lib/episodeRun.js `readyCount`) ; donné, `meta` devient « 1 prêt sur 30 », comme la maquette.
 */
export function dramaEpisodes(format, shown = 6, season = [], { ready } = {}) {
  const n = oneOf(format?.episodes, DRAMA_FORMAT.episodes, DRAMA_FORMAT_DEFAULT.episodes)
  return seasonEpisodes(n, shown, season, { todoTitle: 'Suite à venir', ready })
}

/**
 * Étape ouverte avec le panneau : Épisodes (comme la maquette) dès que la saison est écrite, il y a alors un épisode à montrer ;
 * la Bible pour une série où rien n'est encore écrit (le pitch et le format d'abord). `data` absent (pas encore chargé) : la Bible.
 */
export const dramaStartStep = (data) => (Array.isArray(data?.season) && data.season.length > 0 ? 'units' : 'concept')

/**
 * Informations du cadre et du son sous le modèle de l'épisode (comme les puces de la maquette, « 9:16 » « Son ON ») ; la résolution et
 * la durée, elles, se choisissent. `sound` : le modèle génère le son (lib/episodeRun.js `nativeSound`) ; sinon pas de « Son ON ».
 */
export const dramaSpecs = (ratio, sound = false) => [dramaFormat(ratio).id, sound ? DRAMA.specs.find((x) => x.startsWith('Son')) : null].filter(Boolean)

// Nom affiché d'un personnage ou d'un décor sans nom : « Personnage 3 », « Décor 2 ».
const unnamed = (noun, i) => `${noun} ${i + 1}`

/**
 * Tuiles des personnages (CastGrid) : initiales sur la couleur du personnage (DRAMA.castColors, dans l'ordre). Deux personnages aux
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

/** Tuiles des décors (CastGrid) : un dégradé par décor (DRAMA.setSwatches, dans l'ordre), sans initiales, texte blanc. */
export const setTiles = (sets = []) => sets.map((s, i) => ({
  id: s.id, name: s.name.trim() || unnamed('Décor', i), label: s.name.trim() ? undefined : unnamed('Décor', i), initials: '',
  color: DRAMA.setSwatches[i % DRAMA.setSwatches.length], ink: '#ffffff',
}))

/** Action de l'étape Casting : « Créer les 8 fiches », « Créer la fiche », « Créer les fiches » (aucun personnage). */
export const fichesLabel = (n) => (n > 1 ? `Créer les ${n} fiches` : n === 1 ? 'Créer la fiche' : 'Créer les fiches')

/** Mentions surlignées dans le prompt d'un épisode : personnages puis décors nommés (sans @, pour PromptBox `known`). */
export const dramaMentions = (data) => [...(data?.cast ?? []), ...(data?.sets ?? [])].map((x) => mentionOf(x?.name)).filter(Boolean).map((m) => m.slice(1))

/* Prompt d'un épisode (étape Épisodes) ---------------------------------------------------------------------------------- */

// Phrase terminée par un point (sauf si elle finit déjà par une ponctuation forte ou un guillemet fermant).
const sentence = (s) => (/[.!?…»"]$/.test(s) ? s : `${s}.`)
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s)
// « @Karim (le chef) » : la mention, et la précision (rôle, description) si elle est donnée.
const cited = (items, detail) => items
  .map((x) => ({ at: mentionOf(x?.name), more: String(detail(x) ?? '').trim() }))
  .filter((x) => x.at)
  .map((x) => (x.more ? `${x.at} (${lowerFirst(x.more)})` : x.at))

/** Espaces insécables de la typographie française, y compris dans le résumé saisi : avant « : ; ! ? » », après « « ». */
export const insecables = (t) => String(t ?? '').replace(/ ([:;!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0')

/**
 * Prompt de l'épisode `index` (0 pour le premier) d'une série (`data` normalisé), dans l'esprit de celui de la série d'exemple :
 * genre et cadre (« Short drama, vertical 9:16, gros plans »), titre et résumé de l'épisode, personnages et décors en mentions
 * (@Karim, @Tente) avec leur rôle, règles du short drama en 9:16, durée. Rien d'inventé : un nom, un titre ou un résumé vide est omis.
 * Espaces insécables autour du titre entre guillemets et avant « : », comme dans les autres textes (« Épisode 1 : « » ne finit pas une ligne).
 * Épisode pas encore écrit (au-delà de la saison) : ''.
 */
export function dramaEpisodePrompt(data, index) {
  const d = data ?? {}
  const season = Array.isArray(d.season) ? d.season : []
  const ep = Number.isInteger(index) && index >= 0 ? season[index] : null
  if (!ep) return ''
  const f = d.format ?? {}
  const fmt = dramaFormat(f.ratio)
  const title = String(ep.title ?? '').trim()
  const summary = String(ep.summary ?? '').trim()
  const cast = cited(Array.isArray(d.cast) ? d.cast : [], (c) => c?.role)
  const sets = cited(Array.isArray(d.sets) ? d.sets : [], (s) => s?.desc)
  const parts = [
    `${fmt.genre}, ${fmt.lead}.`,
    title ? `Épisode ${index + 1}\u00a0: «\u00a0${title}\u00a0».` : `Épisode ${index + 1}.`,
    summary && sentence(summary),
    cast.length > 0 && `Personnages\u00a0: ${cast.join(', ')}.`,
    sets.length > 0 && `Décors\u00a0: ${sets.join(', ')}.`,
    fmt.id === '9:16' && 'Accroche dans les 3 premières secondes, cliffhanger à la fin.',
    f.seconds && `Durée ${secondsLabel(f.seconds)}.`,
  ]
  return insecables(parts.filter(Boolean).join(' '))
}

/** Méta sous le prompt : « 10 personnages et décors cités » (mentions connues distinctes du prompt), « 1 personnage ou décor cité ». */
export function citedText(prompt, known) {
  const n = mentionNames(prompt, known).length
  if (n === 0) return 'Aucun personnage ni décor cité'
  return n === 1 ? '1 personnage ou décor cité' : `${n} personnages et décors cités`
}
/** Méta d'un épisode pas encore écrit : son prompt viendra de la Bible. */
export const PROMPT_FROM_BIBLE = 'Écrit par l’IA à partir de la Bible'

/** Texte du prompt d'un épisode pas encore écrit : l'idée (son résumé) s'il y en a une, sinon où écrire la saison. */
export const dramaPromptEmpty = (summary = '') => insecables(`Pas encore de prompt. ${String(summary).trim() ? `Idée : ${sentence(String(summary).trim())}` : 'Écris la saison dans la Bible.'} Le prompt est écrit avec l’épisode.`)

/**
 * Note en pied de la liste des épisodes : ceux qui restent à écrire (« Épisodes 7 à 30 : à écrire dans la Bible », « Épisode 30 : … »),
 * null si tout est écrit.
 */
export function dramaTodoText(written, total) {
  if (!(total > written)) return null
  const from = written + 1
  return `${from === total ? `Épisode ${total}` : `Épisodes ${from} à ${total}`} : à écrire dans la Bible`
}

/* Montage --------------------------------------------------------------------------------------------------------------- */

/** Sous-titres incrustés choisis, ou ceux du cadre tant que l'utilisateur n'a rien choisi. */
export const dramaSubtitles = (data) => data?.subtitles || dramaFormat(data?.format?.ratio).subtitles

const has = (o, k) => o != null && Object.hasOwn(o, k)

/**
 * « Ouverture et fin » (OptionList) pour l'épisode `index` à monter : titre de la série en ouverture, rappel de l'épisode précédent
 * (désactivé à l'épisode 1 : rien à rappeler), carton « À suivre », logo (PRO). Cochés par défaut (sauf le logo) tant que l'utilisateur
 * n'y a pas touché. `name` : nom de la série (vide : « Titre de la série en ouverture »).
 */
export function dramaFinishes(data, { index = 0, name = '' } = {}) {
  const opts = data?.options ?? {}
  const on = (id, fallback) => (has(opts, id) ? opts[id] : fallback)
  const show = String(name).trim()
  const first = index === 0
  return DRAMA.finishes.map((f) => {
    if (f.pro) return { ...f, checked: on(f.id, false) }
    if (f.id === 'title') return { ...f, label: show ? `Titre « ${show} » en ouverture` : 'Titre de la série en ouverture', checked: on(f.id, true) }
    if (f.id === 'recap') return { ...f, disabled: first, hint: first ? f.hint : undefined, checked: first ? false : on(f.id, true) }
    return { ...f, checked: on(f.id, Boolean(f.checked)) }
  })
}

/** Formats d'export du cadre choisi (ExportList), cochés selon les choix enregistrés ; sinon le premier gratuit et coché. */
export const dramaExports = (data) => dramaFormat(data?.format?.ratio).exports.map((x) => (has(data?.exports, x.id) ? { ...x, checked: data.exports[x.id] } : { ...x }))
