/**
 * Productions (D1) : les créations en plusieurs étapes d'un compte — un podcast (`podcast`), une série courte (`drama`), une série
 * faceless (`faceless`), une série d’épisodes animés (`conte`, « Animation » à l’écran), une pub produit (`pub`), plus tard un clip — gardées ici pour suivre l'utilisateur
 * d'un appareil à l'autre. Sans rapport avec les « projets » du site (dossiers locaux de Créations).
 * - Chaque `kind` a sa forme (`SHAPES`) : une fonction pure qui force les types, borne les longueurs, retire les champs inconnus et
 *   remplit les défauts. Le site exporte la même normalisation pour son état initial (apps/web/src/lib/podcastData.js, dramaData.js,
 *   facelessData.js, conteData.js, pubData.js) : les deux doivent rester d'accord.
 * - `data` est remplacé en entier à chaque écriture (jamais fusionné) et relu à travers la même normalisation (une forme qui évolue
 *   s'applique aussi aux lignes anciennes).
 * - `rev` : +1 à chaque écriture. Une écriture cite la version qu'elle modifie ; si une autre l'a devancée, rien n'est écrasé (`conflict`,
 *   avec la version courante, au client de fusionner ou de recharger). La condition est dans l'UPDATE lui-même : atomique.
 * - Au plus MAX_PRODUCTIONS par compte (tous `kind` confondus) : le compte et l'insertion forment une seule requête (INSERT … SELECT …
 *   WHERE (SELECT COUNT(*) …) < max), et D1 exécute les écritures d'une base l'une après l'autre : deux créations simultanées ne passent
 *   pas la limite.
 * Toutes les lectures et écritures sont bornées au compte : la production d'un autre compte est « introuvable », jamais « interdite ».
 */
import { CLIP_SECONDS, EPISODE_FILES_MAX, PODCAST_SEQUENCES, clipSeconds } from '@studio/catalog/episodes'
import { PUB_STYLES, pubStyleId } from '@studio/catalog/stills'
import { BRIEF_CHARS } from '@studio/catalog/text'
import { VOICES } from '@studio/catalog/voices'

export const MAX_PRODUCTIONS = 50
// JSON de `data` après normalisation, en octets : une saison pleine de demandes de BRIEF_CHARS caractères y tient, accents et emoji compris (30 épisodes
// de la série courte : 600 Ko au pire). Loin des 2 Mo d'une ligne D1.
export const MAX_DATA_BYTES = 640 * 1024
export const PRODUCTION_ID = /^[\w-]{1,80}$/
const TITLE_MAX = 80

// Texte : chaîne gardée telle quelle (ni rognée ni mise en forme : l'écriture suit la frappe), nombre fini converti, le reste vide.
// Caractères de contrôle retirés (sauf tabulation et retour à la ligne si `lines`), coupé en points de code (jamais une moitié d'emoji).
const CONTROL = /[\u0000-\u001f\u007f]/g
const CONTROL_INLINE = /[\u0000-\u0008\u000b-\u001f\u007f]/g
export function text(v, max, { lines = false } = {}) {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  // Pré-découpe à 2×max unités UTF-16 (évite d'éclater tout le texte) : max points de code y tiennent toujours, et une moitié
  // d'emoji laissée au bout tombe au-delà des max premiers. Même code que le site (apps/web/src/lib/productionShape.js).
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

/* Podcast ------------------------------------------------------------------------------------------------------------------- */

// Plateaux : les identifiants de PODCAST.studios (apps/web/src/components/project/examples.js), le premier par défaut.
export const PODCAST_STUDIOS = ['salon', 'radio', 'maquis', 'bureau', 'tv', 'scene']
// Sous-titres incrustés : les identifiants de PODCAST.subtitles (examples.js), « Aucun » par défaut comme la maquette.
export const PODCAST_SUBTITLES = ['outline', 'bold', 'none']
export const PODCAST_SUBTITLES_DEFAULT = 'none'
export const PODCAST_FORMAT = { episodes: [6, 8, 10, 12, 20, 24], seconds: CLIP_SECONDS, sequences: PODCAST_SEQUENCES, ratio: ['16:9', '9:16'] }
// Déroulé par défaut : celui de PODCAST.concept.outline (examples.js).
export const PODCAST_OUTLINE = [
  { id: 'the', title: 'Le thé', duration: '5 s' },
  { id: 'sujet', title: 'Le sujet', duration: '25 s' },
  { id: 'question', title: 'La question des auditeurs', duration: '10 s' },
  { id: 'fin', title: 'Le mot de la fin', duration: '5 s' },
]
// Le même du temps des épisodes de plusieurs minutes : jamais retouché, il devient celui d'aujourd'hui.
const LONG_OUTLINE = ['0:40', '≈ 3 min', '1 min', '30 s'].map((duration, i) => ({ ...PODCAST_OUTLINE[i], duration }))
export const PODCAST_HOSTS = [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }]
// Saison écrite (`season`, voir season.js) : 24 épisodes au plus, titre de 70 caractères sur une ligne ; `summary` est la demande de
// l'utilisateur (« Décris ton épisode »), BRIEF_CHARS caractères au plus sur plusieurs lignes. Ce que l'IA écrit reste court : voir WRITTEN (season.js).
export const SEASON_LIMITS = { episodes: 24, title: 70, summary: BRIEF_CHARS }

// Identifiant d'un fichier de la bibliothèque, gardé avec une production.
const FILE_ID = /^[\w:.-]{1,80}$/
/** `{ image }` d'un animateur, d'un personnage ou d'un décor, seulement s'il est valide. */
const imageOf = (it) => (typeof it.image === 'string' && FILE_ID.test(it.image) ? { image: it.image } : {})

/**
 * { concept, format: { episodes, seconds (voir clipSeconds), sequences (1, 2, 4 ou 6 clips de cette durée), ratio }, outline: [{ id, title, duration }] (8 au plus), hosts: [{ id, name, voice, image? }] (exactement 2 ;
 * `image` : son visage, un fichier de la bibliothèque ; sans nom ni image, sa place est libre),
 * studio, subtitles, options: { id: booléen } (20 au plus), exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ BRIEF_CHARS }]
 * (24 au plus) }. Un déroulé absent (pas une liste) prend celui par défaut ; une liste vide reste vide (l'utilisateur a tout retiré).
 * Les animateurs manquants sont complétés, ceux en trop retirés. Une saison absente (pas une liste) est vide : pas encore écrite.
 */
export function normalizePodcast(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  const given = Array.isArray(d.outline)
    ? ids(d.outline.filter(isObject).slice(0, 8).map((o) => ({ id: o.id, title: text(o.title, 60), duration: text(o.duration, 12) })), 24, (i) => `o${i + 1}`)
    : null
  const outline = given && !sameOutline(given, LONG_OUTLINE) ? given : PODCAST_OUTLINE.map((o) => ({ ...o }))
  const duo = Array.isArray(d.hosts) ? d.hosts.filter(isObject).slice(0, 2) : []
  const hosts = ids(PODCAST_HOSTS.map((def, i) => (duo[i] ? { id: duo[i].id, name: text(duo[i].name, 40), voice: text(duo[i].voice, 40), ...imageOf(duo[i]) } : { ...def })), 24, (i) => PODCAST_HOSTS[i].id)
  const season = Array.isArray(d.season)
    ? ids(d.season.filter(isObject).slice(0, 24).map((e) => ({ id: e.id, title: text(e.title, 70), summary: text(e.summary, SEASON_LIMITS.summary, { lines: true }) })), 24, (i) => `ep${i + 1}`)
    : []
  return {
    concept: text(d.concept, 600, { lines: true }),
    format: { episodes: oneOf(f.episodes, PODCAST_FORMAT.episodes, 12), seconds: clipSeconds(f.seconds, 'podcast'), sequences: oneOf(f.sequences, PODCAST_FORMAT.sequences, 1), ratio: oneOf(f.ratio, PODCAST_FORMAT.ratio, '16:9') },
    outline,
    hosts,
    studio: oneOf(d.studio, PODCAST_STUDIOS, PODCAST_STUDIOS[0]),
    subtitles: oneOf(d.subtitles, PODCAST_SUBTITLES, PODCAST_SUBTITLES_DEFAULT),
    options: flags(d.options, 20),
    exports: flags(d.exports, 10),
    season,
  }
}

/* Série courte (drama) ------------------------------------------------------------------------------------------------------ */

// Format : cadre (9:16, le short drama, par défaut ; 16:9, la série en épisodes), nombre d'épisodes, durée d'un épisode (secondes).
export const DRAMA_FORMAT = { ratio: ['9:16', '16:9'], episodes: [6, 10, 20, 30], seconds: CLIP_SECONDS }
// Sous-titres incrustés (identifiants de DRAMA.subtitles, examples.js) ; '' : le défaut du cadre (« Blanc contour » en 9:16, « Aucun » en 16:9).
export const DRAMA_SUBTITLES = ['outline', 'bold', 'none']
// Personnages (12 au plus : nom 40, rôle 50) et décors (6 au plus : nom 40, description 60). Chacun vient d'une image de la bibliothèque
// (`image` : son identifiant), envoyée au modèle en référence ; ceux d'avant n'ont qu'un nom et un détail, gardés tels quels.
export const DRAMA_CAST = { cast: 12, sets: 6, name: 40, role: 50, setDesc: 60 }
// Saison écrite : 30 épisodes au plus (une saison de short drama), titre de 60 caractères sur une ligne, demande de BRIEF_CHARS au plus.
export const DRAMA_SEASON_LIMITS = { episodes: 30, title: 60, summary: BRIEF_CHARS }

/**
 * { concept (le pitch), format: { ratio, episodes, seconds, sound? } (`sound: false` : épisodes muets ; absent : avec le son),
 * cast: [{ id, name, role, image? }] (12 au plus), sets: [{ id, name, desc, image? }] (6 au plus),
 * subtitles ('' : défaut du cadre), options: { id: booléen } (20 au plus), exports: { id: booléen } (10 au plus),
 * season: [{ id, title ≤ 60, summary ≤ BRIEF_CHARS }] (30 au plus) }. Personnages et décors absents (pas une liste) : aucun ; saison absente :
 * pas encore écrite. Mêmes noms de champs que le podcast pour ce qui est commun (`concept`, `format.episodes`, `season`, `options`, `exports`).
 */
export function normalizeDrama(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  const L = DRAMA_CAST
  const S = DRAMA_SEASON_LIMITS
  const list = (x, max) => (Array.isArray(x) ? x.filter(isObject).slice(0, max) : [])
  return {
    concept: text(d.concept, 600, { lines: true }),
    format: {
      ratio: oneOf(f.ratio, DRAMA_FORMAT.ratio, '9:16'), episodes: oneOf(f.episodes, DRAMA_FORMAT.episodes, 30), seconds: clipSeconds(f.seconds, 'drama'),
      ...(f.sound === false ? { sound: false } : {}),
    },
    cast: ids(list(d.cast, L.cast).map((c) => ({ id: c.id, name: text(c.name, L.name), role: text(c.role, L.role), ...imageOf(c) })), 24, (i) => `perso-${i + 1}`),
    sets: ids(list(d.sets, L.sets).map((s) => ({ id: s.id, name: text(s.name, L.name), desc: text(s.desc, L.setDesc), ...imageOf(s) })), 24, (i) => `decor-${i + 1}`),
    subtitles: oneOf(d.subtitles, DRAMA_SUBTITLES, ''),
    options: flags(d.options, 20),
    exports: flags(d.exports, 10),
    season: ids(list(d.season, S.episodes).map((e) => ({ id: e.id, title: text(e.title, S.title), summary: text(e.summary, S.summary, { lines: true }) })), 24, (i) => `ep${i + 1}`),
  }
}

/* Série faceless ------------------------------------------------------------------------------------------------------------ */

// Format : nombre de vidéos, durée d'une vidéo « Images + voix off » (`minutes`) et d'un clip animé (`seconds`), chacune gardée quand on
// passe de l'un à l'autre, cadre (16:9, YouTube, par défaut ; 9:16, Shorts).
export const FACELESS_FORMAT = { episodes: [6, 10, 12, 20], minutes: [3, 5, 8, 10], seconds: CLIP_SECONDS, ratio: ['16:9', '9:16'] }
// Styles visuels et musiques : identifiants de FACELESS.styles et FACELESS.music (apps/web/src/components/project/examples.js), le
// premier par défaut. Sous-titres incrustés : ceux de FACELESS.subtitles (« Jaune gras » par défaut, comme la maquette, quel que soit le
// cadre ; une série enregistrée garde le sien).
export const FACELESS_STYLES = ['peinture', 'gravure', 'cinema', 'anim2d', 'papier']
export const FACELESS_MUSIC = ['kora', 'orchestre', 'balafon', 'none']
export const FACELESS_SUBTITLES = ['outline', 'bold', 'none']
export const FACELESS_SUBTITLES_DEFAULT = 'bold'
// Déroulé par défaut : celui de FACELESS.concept.outline (examples.js). Durées indicatives, ramenées à celle de la vidéo dans les prompts.
export const FACELESS_OUTLINE = [
  { id: 'accroche', title: 'L’accroche', duration: '30 s' },
  { id: 'contexte', title: 'Le contexte', duration: '1 min 30' },
  { id: 'recit', title: 'Le récit', duration: '≈ 5 min' },
  { id: 'lecon', title: 'La leçon et la suite', duration: '1 min' },
]
// Le narrateur (la voix off) : description de la voix de 60 caractères au plus, sur une ligne. `name` (40 au plus) : l'ancien prénom, gardé
// tel qu'enregistré mais plus saisi ni repris dans les prompts.
export const FACELESS_NARRATOR = { name: 40, voice: 60 }
// Voix ElevenLabs du narrateur (vidéos « Images + voix off ») : l'identifiant d'une voix de @studio/catalog/voices, '' pour celle par
// défaut (FACELESS_VOICE_DEFAULT, Brian). Une voix inconnue redevient ''.
export const FACELESS_VOICES = VOICES.map((v) => v.id)
// Saison : 20 vidéos au plus, titre de 70 caractères ; `summary` est la demande de l'utilisateur (« Décris ta vidéo »), BRIEF_CHARS caractères
// au plus sur plusieurs lignes ; `files` : les fichiers joints à une vidéo (identifiants de la bibliothèque, 20 au plus).
export const FACELESS_SEASON_LIMITS = { episodes: 20, title: 70, summary: BRIEF_CHARS, files: EPISODE_FILES_MAX }
/** Fichiers joints : identifiants valides, sans doublon, `max` au plus. */
const fileIds = (v, max) => [...new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && FILE_ID.test(x)) : [])].slice(0, max)

/**
 * Forme d'une série racontée par une voix off sur des images (faceless, conte animé) : une seule normalisation, ses choix et ses
 * défauts donnés par `cfg` ({ kind, format, formatDefault, styles, music, subtitles, subtitlesDefault, outline, narrator, voices, season }).
 * { concept ≤ 600, format: { episodes, minutes, seconds, ratio }, outline: [{ id, title ≤ 60, duration ≤ 12 }] (8 au plus),
 * narrator: { name ≤ 40 (ancien prénom : gardé, plus saisi ni repris), voice ≤ 60, voiceId (`voices` ou '') }, style, music, subtitles, options: { id: booléen } (20 au plus),
 * exports: { id: booléen } (10 au plus), season: [{ id, title ≤ 70, summary ≤ 1 000 (sur plusieurs lignes), files? }]
 * (20 au plus) }. Un déroulé absent (pas une liste) prend celui par défaut ; une liste vide reste vide. Un narrateur absent est vide. Une saison absente est vide : pas encore écrite. Mêmes noms de champs que
 * le podcast pour ce qui est commun (l'unité s'appelle « vidéo » ou « épisode » à l'écran, `season` et `format.episodes` ici).
 * `cfg.recits` (animation seulement) : { récit: déroulé par défaut }, le premier par défaut ; la forme a alors une clé `recit` de plus,
 * en dernier, et le déroulé par défaut suit le récit (`cfg.outline` sert sinon). Sans lui (faceless), ni clé ni changement.
 */
function narratedShape(cfg) {
  const recits = cfg.recits ? Object.keys(cfg.recits) : null
  return (v) => {
    const d = isObject(v) ? v : {}
    const f = isObject(d.format) ? d.format : {}
    const N = cfg.narrator
    const S = cfg.season
    const F = cfg.formatDefault
    const list = (x, max) => (Array.isArray(x) ? x.filter(isObject).slice(0, max) : [])
    const recit = recits ? oneOf(d.recit, recits, recits[0]) : null
    const def = recit ? cfg.recits[recit] : cfg.outline
    const given = Array.isArray(d.outline)
      ? ids(d.outline.filter(isObject).slice(0, 8).map((o) => ({ id: o.id, title: text(o.title, 60), duration: text(o.duration, 12) })), 24, (i) => `o${i + 1}`)
      : null
    // Le déroulé par défaut d'un autre récit, jamais retouché, devient celui du récit choisi (voir NARRATED_RECITS).
    const outline = given && !(recit && recits.some((r) => r !== recit && sameOutline(given, cfg.recits[r]))) ? given : def.map((o) => ({ ...o }))
    const n = isObject(d.narrator) ? d.narrator : {}
    const shape = {
      concept: text(d.concept, 600, { lines: true }),
      format: { episodes: oneOf(f.episodes, cfg.format.episodes, F.episodes), minutes: oneOf(f.minutes, cfg.format.minutes, F.minutes), seconds: clipSeconds(f.seconds, cfg.kind), ratio: oneOf(f.ratio, cfg.format.ratio, F.ratio) },
      outline,
      narrator: { name: text(n.name, N.name), voice: text(n.voice, N.voice), voiceId: oneOf(n.voiceId, cfg.voices, '') },
      style: oneOf(d.style, cfg.styles, cfg.styles[0]),
      music: oneOf(d.music, cfg.music, cfg.music[0]),
      subtitles: oneOf(d.subtitles, cfg.subtitles, cfg.subtitlesDefault),
      options: flags(d.options, 20),
      exports: flags(d.exports, 10),
      season: ids(list(d.season, S.episodes).map((e) => {
        const files = fileIds(e.files, S.files) // gardés seulement s'il y en a
        return { id: e.id, title: text(e.title, S.title), summary: text(e.summary, S.summary, { lines: true }), ...(files.length ? { files } : {}) }
      }), 24, (i) => `ep${i + 1}`),
    }
    return recit ? { ...shape, recit } : shape
  }
}
// Deux déroulés identiques : mêmes lignes, dans le même ordre (identifiant, titre et durée).
const sameOutline = (a, b) => a.length === b.length && a.every((o, i) => o.id === b[i].id && o.title === b[i].title && o.duration === b[i].duration)

/** Série faceless : voir narratedShape (20 vidéos de 3 min, ou 30 s en clip animé, en 16:9 par défaut). */
export const normalizeFaceless = narratedShape({
  kind: 'faceless', format: FACELESS_FORMAT, formatDefault: { episodes: 20, minutes: 3, seconds: 30, ratio: '16:9' }, styles: FACELESS_STYLES, music: FACELESS_MUSIC,
  subtitles: FACELESS_SUBTITLES, subtitlesDefault: FACELESS_SUBTITLES_DEFAULT, outline: FACELESS_OUTLINE, narrator: FACELESS_NARRATOR,
  voices: FACELESS_VOICES, season: FACELESS_SEASON_LIMITS,
})

/* Animation (`kind: 'conte'`) ------------------------------------------------------------------------------------------------ */

// Une série d'épisodes animés racontés en voix off sur des illustrations (« Animation » à l'écran ; l'identifiant `conte` reste celui
// des données) : la forme de la série faceless (narratedShape), ses propres choix. Format : nombre d'épisodes, durée d'un épisode (3 ou
// 5 min ; un clip animé : voir FACELESS_FORMAT), cadre (16:9 par défaut).
export const CONTE_FORMAT = { episodes: [6, 10, 12, 20], minutes: [3, 5], seconds: CLIP_SECONDS, ratio: ['16:9', '9:16'] }
export const CONTE_FORMAT_DEFAULT = { episodes: 10, minutes: 3, seconds: 30, ratio: '16:9' }
// Styles d'illustration et musiques : identifiants de CONTE.styles et CONTE.music (apps/web/src/components/project/examples.js), le
// premier par défaut (les séries d'avant gardent leur style, toujours enregistré). Sous-titres incrustés : ceux de la série faceless
// (« Jaune gras » par défaut).
export const CONTE_STYLES = ['dessin2d', 'anime', 'chibi', 'bd', 'retro', 'dessin3d', 'pate', 'aquarelle', 'album', 'decoupage', 'pastel', 'ombres']
export const CONTE_MUSIC = ['kora', 'balafon', 'djembe', 'none']
export const CONTE_SUBTITLES = FACELESS_SUBTITLES
export const CONTE_SUBTITLES_DEFAULT = 'bold'
// Déroulé par défaut : celui de CONTE.concept.outline (examples.js), 5 min en tout.
export const CONTE_OUTLINE = [
  { id: 'ouverture', title: 'Il était une fois', duration: '20 s' },
  { id: 'personnages', title: 'Les personnages', duration: '1 min' },
  { id: 'epreuve', title: 'L’épreuve', duration: '≈ 2 min' },
  { id: 'denouement', title: 'Le dénouement', duration: '1 min' },
  { id: 'morale', title: 'La morale', duration: '20 s' },
]
// Récit « Libre » : une histoire animée neutre, sans « Il était une fois » ni morale ; même durée totale (5 min), même forme.
export const LIBRE_OUTLINE = [
  { id: 'ouverture', title: 'L’ouverture', duration: '20 s' },
  { id: 'personnage', title: 'Le personnage', duration: '1 min' },
  { id: 'probleme', title: 'Le problème', duration: '≈ 2 min' },
  { id: 'tournant', title: 'Le tournant', duration: '1 min' },
  { id: 'fin', title: 'La fin', duration: '20 s' },
]
// Style de récit (`recit`) de toute la production : 'conte' (par défaut : un conte raconté par un conteur, « Il était une fois »,
// une morale ; les productions d'avant gardent exactement ce comportement) ou 'libre' (une histoire racontée par un narrateur). Chacun
// a son déroulé par défaut ; un déroulé resté celui par défaut d'un récit suit le récit choisi (voir narratedShape).
export const NARRATED_RECITS = { conte: CONTE_OUTLINE, libre: LIBRE_OUTLINE }
export const CONTE_RECITS = Object.keys(NARRATED_RECITS)
// Le narrateur : mêmes bornes et mêmes voix ElevenLabs que celui de la faceless ('' : la voix par défaut de l'animation, George).
export const CONTE_NARRATOR = FACELESS_NARRATOR
export const CONTE_VOICES = FACELESS_VOICES
// Saison : les bornes de la série faceless (demande de 1 000 caractères sur plusieurs lignes, fichiers joints).
export const CONTE_SEASON_LIMITS = FACELESS_SEASON_LIMITS

/** Animation : voir narratedShape (10 épisodes de 3 min, ou 30 s en clip animé, en 16:9 par défaut, récit « conte »), plus `recit`. */
export const normalizeConte = narratedShape({
  kind: 'conte', format: CONTE_FORMAT, formatDefault: CONTE_FORMAT_DEFAULT, styles: CONTE_STYLES, music: CONTE_MUSIC,
  subtitles: CONTE_SUBTITLES, subtitlesDefault: CONTE_SUBTITLES_DEFAULT, outline: CONTE_OUTLINE, narrator: CONTE_NARRATOR,
  voices: CONTE_VOICES, season: CONTE_SEASON_LIMITS, recits: NARRATED_RECITS,
})

/* Pub produit (`kind: 'pub'`) ----------------------------------------------------------------------------------------------- */

// Une pub de quelques secondes, en un seul clip, refaite en plusieurs versions. Styles : PUB_STYLES (@studio/catalog/stills), le
// premier par défaut ; un style d'avant devient le plus proche (pubStyleId). Cadres : le premier par défaut (vertical, pour le téléphone).
export const PUB_FORMAT = { seconds: CLIP_SECONDS, ratio: ['9:16', '1:1', '16:9'] }
export const PUB_LIMITS = FACELESS_SEASON_LIMITS

/**
 * { format: { seconds, ratio }, style, season: [{ id, title ≤ 70, summary ≤ BRIEF_CHARS (la demande), files? (les photos du produit), style?
 * (celui de sa vidéo, noté au lancement : deux versions peuvent avoir le leur) }]
 * (20 versions au plus) } ; la même forme que pubData.js côté site.
 */
export function normalizePub(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  return {
    format: { seconds: clipSeconds(f.seconds, 'pub'), ratio: oneOf(f.ratio, PUB_FORMAT.ratio, PUB_FORMAT.ratio[0]) },
    style: pubStyleId(d.style) ?? PUB_STYLES[0],
    season: ids((Array.isArray(d.season) ? d.season.filter(isObject).slice(0, PUB_LIMITS.episodes) : []).map((e) => {
      const files = fileIds(e.files, PUB_LIMITS.files) // gardés seulement s'il y en a
      return { id: e.id, title: text(e.title, PUB_LIMITS.title), summary: text(e.summary, PUB_LIMITS.summary, { lines: true }), ...(files.length ? { files, ...(e.carried === true ? { carried: true } : {}) } : {}), ...(pubStyleId(e.style) ? { style: pubStyleId(e.style) } : {}) }
    }), 24, (i) => `ep${i + 1}`),
  }
}

/* Toutes les productions ---------------------------------------------------------------------------------------------------- */

const SHAPES = { podcast: normalizePodcast, drama: normalizeDrama, faceless: normalizeFaceless, conte: normalizeConte, pub: normalizePub }
export const KINDS = Object.keys(SHAPES)

/** { title, data } normalisés pour ce `kind` ; null si le `kind` est inconnu. Pure. */
export function normalizeProduction(kind, title, data) {
  if (!Object.hasOwn(SHAPES, kind)) return null
  return { title: text(title, TITLE_MAX), data: SHAPES[kind](data) }
}

/** Taille en octets du JSON de `data`, tel qu'il est écrit dans D1. */
export const dataBytes = (data) => new TextEncoder().encode(JSON.stringify(data)).length

const newId = () => `prod-${crypto.randomUUID()}`
const COLUMNS = 'id, kind, title, data, rev, created_at, updated_at'

/** Une ligne telle que l'application la reçoit : `data` relu et renormalisé (JSON illisible : la forme par défaut). */
function view(row) {
  let data = {}
  try { data = JSON.parse(row.data) } catch { /* ligne abîmée : défauts */ }
  return { id: row.id, kind: row.kind, title: row.title, data: SHAPES[row.kind] ? SHAPES[row.kind](data) : data, rev: row.rev, created_at: row.created_at, updated_at: row.updated_at }
}

/** Mes productions (d'un `kind`, ou toutes), les plus récentes d'abord, MAX_PRODUCTIONS au plus, sans `data`. */
export async function listProductions(db, account, kind) {
  const filter = kind ? ' AND kind = ?2' : ''
  const { results } = await db.prepare(`SELECT id, kind, title, rev, created_at, updated_at FROM productions WHERE user_id = ?1${filter} ORDER BY updated_at DESC LIMIT ${MAX_PRODUCTIONS}`)
    .bind(...(kind ? [account, kind] : [account])).all()
  return results
}

/** Une production du compte, ou null (absente ou à un autre compte). */
export async function getProduction(db, account, id) {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM productions WHERE id = ?1 AND user_id = ?2`).bind(id, account).first()
  return row ? view(row) : null
}

/**
 * Crée une production : { production } ou { error: 'bad_kind' | 'too_large' | 'too_many' }. `title` et `data` facultatifs (défauts
 * du `kind`). Le compte des productions existantes et l'insertion sont une seule requête (voir l'en-tête).
 */
export async function createProduction(db, account, { kind, title, data } = {}, { now = Date.now(), id = newId(), max = MAX_PRODUCTIONS, maxBytes = MAX_DATA_BYTES } = {}) {
  const norm = normalizeProduction(kind, title, data)
  if (!norm) return { error: 'bad_kind' }
  if (dataBytes(norm.data) > maxBytes) return { error: 'too_large' }
  const r = await db.prepare(`INSERT INTO productions (id, user_id, kind, title, data, rev, created_at, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5, 1, ?6, ?6 WHERE (SELECT COUNT(*) FROM productions WHERE user_id = ?2) < ?7`)
    .bind(id, account, kind, norm.title, JSON.stringify(norm.data), now, max).run()
  if ((r.meta?.changes ?? 0) === 0) return { error: 'too_many' }
  return { production: { id, kind, title: norm.title, data: norm.data, rev: 1, created_at: now, updated_at: now } }
}

/**
 * Écrit `title` et/ou `data` (absent ou null : inchangé ; `data` remplace l'ancien en entier) si `rev` est la version stockée.
 * Rend { production } (rev + 1), { error: 'conflict', production } (version courante), { error: 'not_found' } ou { error: 'too_large' }.
 * La ligne est lue d'abord (son `kind` dit comment normaliser) ; l'UPDATE garde la condition sur `rev` : une écriture arrivée entre
 * la lecture et l'UPDATE le fait échouer, relu ensuite en conflit (ou en « introuvable » si elle a été supprimée entre-temps).
 */
export async function updateProduction(db, account, id, { rev, title, data } = {}, { now = Date.now(), maxBytes = MAX_DATA_BYTES } = {}) {
  const current = await getProduction(db, account, id)
  if (!current) return { error: 'not_found' }
  if (current.rev !== rev) return { error: 'conflict', production: current }
  // Un onglet ouvert avant l'arrivée du récit enregistre des données sans `recit` : on garde celui déjà enregistré, pour qu'une
  // sauvegarde de cet onglet ne ramène pas en silence une série « Libre » au récit « Conte » (et à son déroulé).
  let kept = current.kind === 'conte' && data && typeof data === 'object' && !Array.isArray(data) && !('recit' in data) && current.data?.recit
    ? { ...data, recit: current.data.recit }
    : data
  // De même pour la durée d'un clip : un onglet d'avant l'enregistre sans elle, ou en envoie une qui n'existe plus (60 ou 90 s).
  const f = kept?.format
  if (f && typeof f === 'object' && !Array.isArray(f) && !CLIP_SECONDS.includes(Number(f.seconds)) && current.data?.format?.seconds) {
    kept = { ...kept, format: { ...f, seconds: current.data.format.seconds } }
  }
  // De même pour les séquences d'un podcast : un onglet d'avant l'enregistre sans elles, le nombre choisi reste.
  if (current.kind === 'podcast' && f && typeof f === 'object' && !Array.isArray(f) && !('sequences' in f) && current.data?.format?.sequences) {
    kept = { ...kept, format: { ...kept.format, sequences: current.data.format.sequences } }
  }
  const norm = normalizeProduction(current.kind, title, kept)
  if (data != null && dataBytes(norm.data) > maxBytes) return { error: 'too_large' }
  const row = await db.prepare(`UPDATE productions SET title = COALESCE(?4, title), data = COALESCE(?5, data), rev = rev + 1, updated_at = MAX(?6, updated_at)
    WHERE id = ?1 AND user_id = ?2 AND rev = ?3 RETURNING ${COLUMNS}`)
    .bind(id, account, rev, title == null ? null : norm.title, data == null ? null : JSON.stringify(norm.data), now).first()
  if (row) return { production: view(row) }
  const latest = await getProduction(db, account, id)
  return latest ? { error: 'conflict', production: latest } : { error: 'not_found' }
}

/** Supprime une production du compte ; faux si elle n'existe pas (ou est à un autre compte). */
export async function deleteProduction(db, account, id) {
  const r = await db.prepare('DELETE FROM productions WHERE id = ?1 AND user_id = ?2').bind(id, account).run()
  return (r.meta?.changes ?? 0) > 0
}
