/**
 * Vidéo faceless et conte animé « Images + voix off » (moteur `stills`) : pour chaque partie d'environ une minute, une voix off
 * ElevenLabs v3 en français et STILLS_IMAGES_PER_PART images fixes Nano Banana 2, puis un seul assemblage `faceless-compose`
 * (fal-ai/ffmpeg-api/compose) qui pose les images sur une piste image et les voix sur une piste audio. La durée de chaque image
 * suit la durée mesurée de la voix de sa partie.
 *
 * Pur, sans dépendance : l'API s'en sert pour le prix facturé, le découpage du script, les textes envoyés aux modèles et l'entrée de
 * l'assemblage ; le site pour afficher le devis avant le clic. Le devis ne dépend jamais du texte du script : chaque voix est
 * facturée un bloc de 1 000 caractères (la narration d'une partie est plafonnée à STILLS_NARRATION_MAX au lancement), donc le
 * site et le serveur calculent le même prix sans découper le script.
 *
 * Exécution figée dans les colonnes existantes : `episodes.model = 'stills:<voix>'` (ex. `stills:Brian`), `resolution = '1K' | '2K'`,
 * `seconds` ∈ stillsSecondsFor(kind). Changer un modèle plus tard veut dire un nouvel identifiant de moteur (`stills2`) : les anciennes
 * exécutions restent reproductibles.
 */
import { AUDIO_MODELS, IMAGE_MODELS, imageCost, toJetons, voiceCost } from './models.js'
import { VOICES, voiceDefaultFor } from './voices.js'

/** Le moteur et ses trois modèles : images, voix, assemblage (outil interne de tools.js). */
export const STILLS_ENGINE = Object.freeze({ id: 'stills', image: 'nano-banana-2', tts: 'eleven-v3', compose: 'faceless-compose' })

/** Secondes nominales d'une partie : environ 1 min de voix, une voix et STILLS_IMAGES_PER_PART images par partie. */
export const STILLS_PART_SECS = 60
/** Images par partie (environ une toutes les 10 s) : le premier levier du prix. */
export const STILLS_IMAGES_PER_PART = 6
/** Résolutions proposées, la première par défaut, et leurs libellés. */
export const STILLS_RESOLUTIONS = ['1K', '2K']
export const STILLS_DEFAULT_RESOLUTION = '1K'
export const STILLS_RESOLUTION_LABELS = { '1K': 'Standard', '2K': 'HD' }
/** Durées autorisées, en secondes (3, 5, 8 et 10 min) : le nombre de parties est `seconds / STILLS_PART_SECS`. */
export const STILLS_SECONDS = [180, 300, 480, 600]
/** Durées autorisées par `kind` : 3 à 10 min pour la vidéo faceless, 3 et 5 min pour le conte animé. */
export const STILLS_SECONDS_BY_KIND = Object.freeze({ faceless: STILLS_SECONDS, conte: Object.freeze([180, 300]) })
/** Les `kind` racontés par une seule voix off sur des images (moteur `stills` proposé). */
export const NARRATED_KINDS = Object.keys(STILLS_SECONDS_BY_KIND)
export const isNarrated = (kind) => typeof kind === 'string' && Object.hasOwn(STILLS_SECONDS_BY_KIND, kind)
/** Les `kind` dont la demande part telle quelle au modèle vidéo, avec les fichiers joints : ceux racontés (en clip animé), et la pub produit, toujours en clip. */
export const isDirect = (kind) => isNarrated(kind) || kind === 'pub'
/** Durées « Images + voix off » autorisées pour ce `kind` (aucune hors faceless et conte). */
export const stillsSecondsFor = (kind) => (isNarrated(kind) ? STILLS_SECONDS_BY_KIND[kind] : [])
/** Pause entre deux parties et durée de la dernière image après la fin de la voix, en ms. */
export const STILLS_GAP_MS = 400
export const STILLS_TAIL_MS = 800
/** Durée minimale d'une image à l'écran (ms) : une image plus courte est fondue dans sa voisine. */
export const STILLS_MIN_IMAGE_MS = 1500
/** Langue de la voix off (`language_code` d'ElevenLabs). */
export const STILLS_LANGUAGE = 'fr'
/** Format des images : jpeg, plus léger que le png pour R2 et pour l'assemblage. */
export const STILLS_IMAGE_FORMAT = 'jpeg'
/**
 * Caractères de narration d'une partie : au plus STILLS_NARRATION_MAX (refusé au lancement, `part_too_long`, avant tout débit),
 * environ STILLS_NARRATION_TARGET demandés à l'IA. Une partie tient ainsi dans un seul bloc facturé (STILLS_TTS_BLOCK) et sa voix
 * dans le double de sa durée nominale (voir timelineIssue).
 */
export const STILLS_NARRATION_MAX = 1000
export const STILLS_NARRATION_TARGET = 800
/** Bloc de caractères facturé par ElevenLabs : chaque voix est facturée exactement un bloc. */
export const STILLS_TTS_BLOCK = 1000
/** Caractères de script demandés par seconde, tout compris (lignes d'images, « Narrateur : »). */
export const STILLS_CHARS_PER_SEC = 20
/** Part des images d'une vidéo qui peut échouer et être remplacée par une voisine (au moins une image réussie par partie). */
export const STILLS_IMAGE_TOLERANCE = 0.2
/** Générations d'une exécution actives à la fois chez fal : les voix d'abord, puis les images au fil des places libérées. */
export const STILLS_MAX_ACTIVE = 24
/** Durée maximale acceptée par l'assemblage : STILLS_TIMELINE_SLACK × la durée nominale + STILLS_TIMELINE_EXTRA_MS. */
export const STILLS_TIMELINE_SLACK = 2
export const STILLS_TIMELINE_EXTRA_MS = 5000
/** Prix de l'assemblage chez fal : 0,0002 $ par seconde (PROVISOIRE), avec une marge ×1,5 sur la durée nominale. */
export const COMPOSE_USD_PER_SEC = 0.0002
export const COMPOSE_MARGIN = 1.5
/** Cadrages qui distinguent les images tirées d'une même ligne d'images. */
export const STILLS_SHOTS = ['plan large', 'détail en gros plan', 'plan moyen', 'vue en plongée', 'contre-jour', 'plan d’ensemble']

/**
 * Style visuel d'une vidéo faceless en clips animés (moteur v1), par identifiant de FACELESS_STYLES (libellés de FACELESS.styles
 * dans apps/web/src/components/project/examples.js). Textes inchangés à l'octet près : ils partent dans les prompts des clips.
 */
export const FACELESS_STYLE_TEXT = {
  peinture: 'peinture historique animée : tableaux qui prennent vie, lumière dorée, grain de toile',
  gravure: 'gravure ancienne animée : encre et papier jauni, traits fins',
  cinema: 'images de cinéma réalistes : paysages, désert, foules vues de loin, objets en gros plan',
  anim2d: 'animation 2D : aplats de couleurs, personnages vus de dos ou en silhouette',
  papier: 'papier découpé : collages en couches, motifs bogolan',
}
/** Le même style pour des images fixes (moteur `stills`) : rien d'« animé », rien qui « prend vie ». */
export const STILLS_STYLE_TEXT = {
  peinture: 'peinture historique à l’huile : tableau de maître, lumière dorée, grain de toile',
  gravure: 'gravure ancienne : encre noire sur papier jauni, traits fins, hachures',
  cinema: 'photographie de cinéma réaliste : paysages, désert, foules vues de loin, objets en gros plan, lumière naturelle',
  anim2d: 'illustration 2D : aplats de couleurs, contours nets, personnages vus de dos ou en silhouette',
  papier: 'papier découpé : collages en couches, motifs bogolan, ombres douces entre les couches',
}

/**
 * Style visuel d'un conte animé en clips animés, par identifiant de CONTE_STYLES (libellés de CONTE.styles dans
 * apps/web/src/components/project/examples.js) : dessin animé, animation en volume (voir isVolumeStyle) et livre illustré. Les cinq
 * styles de livre sont les premiers venus : textes inchangés à l'octet près, ils sont dans l'empreinte des images déjà faites.
 */
export const CONTE_STYLE_TEXT = {
  dessin2d: 'dessin animé 2D : contours nets, aplats de couleurs vives, grands yeux expressifs, décors simples et lumineux',
  anime: 'animé japonais : traits fins, grands yeux brillants, ombres en aplats, ciels et lumières spectaculaires',
  chibi: 'dessin animé chibi : petits personnages à grosse tête, corps ronds, visages adorables, couleurs douces et gaies',
  bd: 'bande dessinée animée : contours épais à l’encre, trames de points, couleurs franches, ombres noires, sans bulle',
  retro: 'dessin animé rétro : encre fine, couleurs passées, grain de vieux papier imprimé, visages naturels et expressifs, jamais caricaturés',
  dessin3d: 'dessin animé 3D : personnages stylisés en volume, matières douces, lumière chaude, décors soignés',
  pate: 'pâte à modeler animée image par image : figurines modelées à la main, traces de doigts, décors miniatures',
  aquarelle: 'aquarelle animée pour enfants : couleurs chaudes et douces, contours légers, papier texturé',
  album: 'album illustré animé : personnages dessinés aux traits ronds, couleurs vives, décors de savane et de village',
  decoupage: 'papier découpé animé : personnages en papier, collages en couches, motifs de pagne wax',
  pastel: 'craies pastel animées : textures poudrées, couleurs tendres, lumière du soir',
  ombres: 'théâtre d’ombres animé : silhouettes découpées devant un ciel orangé, comme à la veillée',
}
/** Le même style pour des images fixes (moteur `stills`) : rien d'« animé ». */
export const CONTE_STILLS_STYLE_TEXT = {
  dessin2d: 'cartoon 2D : contours nets, aplats de couleurs vives, grands yeux expressifs, décors simples et lumineux',
  anime: 'illustration de style manga japonais en couleurs : traits fins, grands yeux brillants, ombres en aplats, ciels et lumières spectaculaires',
  chibi: 'illustration de style chibi : petits personnages à grosse tête, corps ronds, visages adorables, couleurs douces et gaies',
  bd: 'case de bande dessinée : contours épais à l’encre, trames de points, couleurs franches, ombres noires, sans bulle',
  retro: 'cartoon rétro imprimé : encre fine, couleurs passées, grain de vieux papier, visages naturels et expressifs, jamais caricaturés',
  dessin3d: 'image de synthèse 3D de film familial : personnages stylisés en volume, matières douces, lumière chaude, décors soignés',
  pate: 'scène miniature en pâte à modeler : figurines modelées à la main, traces de doigts visibles, décors en pâte et en carton',
  aquarelle: 'illustration de livre pour enfants à l’aquarelle douce, couleurs chaudes, contours légers, papier texturé',
  album: 'illustration d’album jeunesse : personnages dessinés aux traits ronds, couleurs vives, décors de savane et de village',
  decoupage: 'papier découpé : personnages en papier, collages en couches, motifs de pagne wax, ombres douces entre les couches',
  pastel: 'dessin aux craies pastel : textures poudrées, couleurs tendres, lumière du soir',
  ombres: 'théâtre d’ombres : silhouettes découpées en noir devant un ciel orangé, lueur d’un feu de veillée',
}

/** Style d'une pub produit, par identifiant (libellés : PUB.styles dans apps/web/src/components/project/examples.js), le premier par défaut. */
export const PUB_STYLE_TEXT = {
  spot: 'spot publicitaire classique : rythme serré, accroche dès la première seconde, image léchée, lumière soignée, le bénéfice du produit bien visible, plan final sur le produit',
  ugc: 'vidéo filmée au téléphone, comme sur les réseaux sociaux : caméra à la main, lumière naturelle, produit essayé en situation réelle, ton spontané, coupes rapides',
  demo: 'démonstration du produit : le problème d’abord, puis le produit utilisé en gros plan, enfin le résultat ; l’avant et l’après sous le même cadrage',
  motion: 'motion design : animation graphique en aplats de couleurs vives, formes et icônes qui bougent en rythme autour du produit, transitions fluides',
  temoin: 'témoignage : une personne parle du produit comme en interview, chez elle ou à son travail, lumière douce, avec des plans du produit utilisé',
  coulisses: 'coulisses de fabrication, façon documentaire : l’atelier, les matières, les mains au travail, les gestes du métier, lumière naturelle, caméra proche',
  histoire: 'court-métrage de marque : des personnages, une émotion, un petit récit en images, lumière de cinéma ; le produit y a sa place naturelle',
}
export const PUB_STYLES = Object.keys(PUB_STYLE_TEXT)
// Les styles d'avant, encore notés dans des pubs enregistrées : chacun devient le plus proche.
const PUB_STYLES_BEFORE = { tele: 'spot', studio: 'spot', rue: 'ugc', anim: 'motion' }
/** Identifiant d'aujourd'hui d'un style de pub, celui d'avant compris ; undefined s'il est inconnu. */
export const pubStyleId = (id) => (PUB_STYLES.includes(id) ? id : typeof id === 'string' && Object.hasOwn(PUB_STYLES_BEFORE, id) ? PUB_STYLES_BEFORE[id] : undefined)

/** Styles d'animation « en volume » (3D, pâte à modeler) : leurs personnages ne sont pas « dessinés », et les prompts ne le disent pas. */
export const isVolumeStyle = (id) => id === 'dessin3d' || id === 'pate'

const own = (map, id, fallback) => (typeof id === 'string' && Object.hasOwn(map, id) ? map[id] : map[fallback])
/** Texte du style d'un clip animé : celui du conte (style inconnu : aquarelle, le style d'origine), de la pub (repli : le premier) ou de la vidéo faceless (repli peinture). */
export const clipStyleText = (kind, id) => (kind === 'conte'
  ? own(CONTE_STYLE_TEXT, id, 'aquarelle')
  : kind === 'pub' ? own(PUB_STYLE_TEXT, pubStyleId(id), PUB_STYLES[0])
  : FACELESS_STYLE_TEXT[id] ?? FACELESS_STYLE_TEXT.peinture)
/** Texte du style d'une image fixe : celui du conte (repli aquarelle) ou de la vidéo faceless (repli peinture). */
export const stillsStyleText = (kind, id) => (kind === 'conte'
  ? own(CONTE_STILLS_STYLE_TEXT, id, 'aquarelle')
  : STILLS_STYLE_TEXT[id] ?? STILLS_STYLE_TEXT.peinture)

const round = (n) => Math.round(n * 10) / 10
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const len = (s) => [...s].length
/** Une ligne : caractères de contrôle et invisibles retirés, espaces resserrés, sans « @ » (aucune référence citée). */
const one = (v) => (typeof v === 'string' ? v.replace(/\p{C}/gu, ' ').replace(/@/g, ' ').replace(/\s+/g, ' ').trim() : '')
const cut = (s, max) => (len(s) > max ? [...s].slice(0, max).join('').trim() : s)

/* Modèles et prix ---------------------------------------------------------------------------------------------------------- */

const IMAGE_MODEL = IMAGE_MODELS.find((m) => m.id === STILLS_ENGINE.image)
const TTS_MODEL = AUDIO_MODELS.find((m) => m.id === STILLS_ENGINE.tts)

/** Prix d'une image à cette résolution (une image par appel) : 2,9 cauris en 1K, 4,3 en 2K. */
export const stillsImageCost = (resolution) => imageCost(IMAGE_MODEL, resolution, 1)
/** Prix d'une voix : toujours un bloc de STILLS_TTS_BLOCK caractères (3,6 cauris), quel que soit le texte. */
export const stillsVoiceCost = () => voiceCost(TTS_MODEL, STILLS_TTS_BLOCK)
/** Coût fournisseur de l'assemblage (USD) pour une durée nominale : il ne dépend que d'elle, jamais des durées mesurées. */
export const composeUsd = (seconds) => COMPOSE_USD_PER_SEC * seconds * COMPOSE_MARGIN
/** Prix de l'assemblage en cauris : 1,9 (3 min), 3,2 (5 min), 5,2 (8 min), 6,5 (10 min). Égal à `toolCost(faceless-compose, { seconds })`. */
export const composeCost = (seconds) => toJetons(composeUsd(seconds))

/**
 * Places des photos de l'utilisateur parmi les images d'une vidéo de `seconds` secondes : `count` photos réparties régulièrement (au
 * plus une par place), dans leur ordre. Rend [[p, k], …] (partie, rang de l'image dans sa partie).
 */
export function photoSlots(seconds, count) {
  const total = Math.round((seconds / STILLS_PART_SECS) * STILLS_IMAGES_PER_PART)
  const n = Math.max(0, Math.min(Math.trunc(Number(count)) || 0, total))
  return Array.from({ length: n }, (_, i) => Math.floor(((i + 0.5) * total) / n)).map((at) => [Math.floor(at / STILLS_IMAGES_PER_PART), at % STILLS_IMAGES_PER_PART])
}

/**
 * Plan et devis d'une vidéo : { ok: true, engine: 'stills', resolution, seconds, parts: [{ secs, voice: { cost }, images: [{ cost }] }],
 * compose: { cost }, items, images, voices, cost } ou { ok: false, error } (`unsupported_resolution`, `invalid_duration`).
 * `items` = générations réservées ensemble (voix + images : P × (K + 1)) ; l'assemblage est une réservation à part (`compose.cost`).
 * Chaque élément est arrondi au dixième séparément, comme la facturation ; `cost` est leur somme.
 * `photos` : nombre de photos de l'utilisateur ; chacune prend la place d'une image (voir photoSlots), qui n'est alors ni générée ni
 * facturée (`{ cost: 0, photo: true }`, absente de `items`).
 */
export function stillsPlan({ seconds, resolution, photos = 0 } = {}) {
  if (!STILLS_RESOLUTIONS.includes(resolution)) return { ok: false, error: 'unsupported_resolution' }
  if (!STILLS_SECONDS.includes(seconds)) return { ok: false, error: 'invalid_duration' }
  const n = seconds / STILLS_PART_SECS
  const image = stillsImageCost(resolution)
  const voice = stillsVoiceCost()
  const parts = Array.from({ length: n }, () => ({
    secs: STILLS_PART_SECS, voice: { cost: voice }, images: Array.from({ length: STILLS_IMAGES_PER_PART }, () => ({ cost: image })),
  }))
  const taken = photoSlots(seconds, photos)
  for (const [p, k] of taken) parts[p].images[k] = { cost: 0, photo: true }
  const compose = { cost: composeCost(seconds) }
  const cost = round(sum(parts.map((p) => p.voice.cost + sum(p.images.map((i) => i.cost)))) + compose.cost)
  const images = n * STILLS_IMAGES_PER_PART
  return { ok: true, engine: STILLS_ENGINE.id, resolution, seconds, parts, compose, items: images - taken.length + n, images, voices: n, cost }
}

/**
 * Résumé du devis pour l'affichage et pour `GET …/episodes` : { ok, cost, parts, images, voices, items } ; en cas d'erreur,
 * { ok: false, error, cost: null, parts: 0, images: 0, voices: 0, items: 0 }.
 */
export function stillsQuote({ seconds, resolution, photos = 0 } = {}) {
  const p = stillsPlan({ seconds, resolution, photos })
  if (!p.ok) return { ok: false, error: p.error, cost: null, parts: 0, images: 0, voices: 0, items: 0 }
  return { ok: true, cost: p.cost, parts: p.parts.length, images: p.images, voices: p.voices, items: p.items }
}

/** Devis de chaque résolution pour une durée : { '1K': stillsQuote(…), '2K': stillsQuote(…) }. */
export const stillsQuotes = (seconds) => Object.fromEntries(STILLS_RESOLUTIONS.map((r) => [r, stillsQuote({ seconds, resolution: r })]))

/* Identifiant de modèle ---------------------------------------------------------------------------------------------------- */

const PREFIX = `${STILLS_ENGINE.id}:`
const knownVoice = (v) => VOICES.some((x) => x.id === v)

/** Vrai pour le pseudo-modèle seul (`'stills'`, choix du site) comme pour une exécution (`'stills:Brian'`). */
export const isStills = (id) => typeof id === 'string' && (id === STILLS_ENGINE.id || id.startsWith(PREFIX))
/** La voix du narrateur : celle de la production si elle est connue (VOICES), sinon la voix par défaut du `kind` (voiceDefaultFor). */
export const stillsVoice = (voiceId, kind = 'faceless') => (knownVoice(voiceId) ? voiceId : voiceDefaultFor(kind))
/** Identifiant figé dans `episodes.model` : `'stills:<voix>'` (voix inconnue ou vide : la voix par défaut du `kind`). */
export const stillsModelId = (voiceId, kind = 'faceless') => `${PREFIX}${stillsVoice(voiceId, kind)}`

/**
 * Lit un identifiant de modèle : `'stills:Brian'` → { id: 'stills', voice: 'Brian' } ; `'stills'` seul → { id: 'stills', voice: null }
 * (un lancement l'exige avec sa voix : `unknown_voice`) ; voix absente de VOICES, ou autre modèle → null.
 * Sert au site à reconnaître une exécution à reprendre (même moteur, voix comparée à `narrator.voiceId`).
 */
export function parseStillsModel(id) {
  if (!isStills(id)) return null
  if (id === STILLS_ENGINE.id) return { id: STILLS_ENGINE.id, voice: null }
  const voice = id.slice(PREFIX.length)
  return knownVoice(voice) ? { id: STILLS_ENGINE.id, voice } : null
}

/**
 * Ce que le site affiche du choix « Images + voix off » (le serveur y ajoute `available`) : même forme de base qu'un modèle d'épisode
 * (episodeModelView), plus `engine`, les libellés de résolution, les images et secondes par partie et les voix. Les durées et la
 * voix par défaut suivent le `kind` (faceless par défaut).
 */
export const stillsModelView = (kind = 'faceless') => ({
  id: STILLS_ENGINE.id, engine: STILLS_ENGINE.id, name: 'Images + voix off', tagline: 'Nano Banana 2 + ElevenLabs', provider: 'fal',
  resolutions: [...STILLS_RESOLUTIONS], resolutionLabels: { ...STILLS_RESOLUTION_LABELS }, defaultResolution: STILLS_DEFAULT_RESOLUTION,
  perPart: { images: STILLS_IMAGES_PER_PART, secs: STILLS_PART_SECS }, seconds: [...stillsSecondsFor(kind)],
  voices: VOICES.map((v) => v.id), voiceDefault: voiceDefaultFor(kind),
})

/**
 * Graine d'une exécution pour Nano Banana (même graine pour toutes ses images : un rendu plus homogène, sans garantie) : les
 * 8 premiers chiffres hexadécimaux de l'identifiant d'exécution, ramenés dans un entier signé 32 bits positif ; sinon un hachage.
 */
export function stillsSeed(runId) {
  const s = String(runId ?? '')
  const hex = s.replace(/-/g, '').slice(0, 8)
  if (/^[0-9a-f]{8}$/i.test(hex)) return parseInt(hex, 16) & 0x7fffffff
  let h = 0x811c9dc5 // FNV-1a
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0 }
  return h & 0x7fffffff
}

/* Script : narration et lignes d'images ------------------------------------------------------------------------------------ */

// « [Partie 2] », « Partie 2 : », « ## Partie 2 » seuls sur leur ligne (même règle que le découpage du script dans l'API).
const MARKER = /^[ \t]*(?:#{1,6}[ \t]*)?\[?[ \t]*partie[ \t]+(\d{1,2})[ \t]*\]?[ \t]*[:.–—-]?[ \t]*$/iu
// Préfixe d'orateur : « Narrateur : », « Voix off : », ou un prénom seul (« Awa : ») ; une seule voix lit tout.
const SPEAKER = /^\s*(?:[Nn]arrat(?:eur|rice)|[Vv]oix[  ]off|\p{Lu}[\p{L}\p{M}'’-]{0,23})[ \t  ]*:[ \t  ]*/u
const IMAGE_LINE = /^\s*\((.*?)\)\s*(.*)$/u

/** Une ligne dite : crochets retirés (ElevenLabs v3 lit « […] » comme une indication de jeu), orateur retiré, espaces resserrés. */
const spoken = (line) => line.replace(/\[[^\]\n]*\]/g, ' ').replace(/[[\]]/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(SPEAKER, '').replace(/\s+/g, ' ').trim()

/**
 * Une partie du script en blocs : [{ image: string | null, narration: string }]. Une ligne entre parenthèses ouvre un bloc (son
 * texte est la ligne d'images ; ce qui suit la parenthèse sur la même ligne est déjà de la narration) ; les lignes suivantes sont
 * sa narration, une phrase par ligne, sans « Narrateur : » ni autre orateur ni crochets. Les marqueurs « [Partie k] », les lignes
 * vides et les parenthèses vides sans narration sont ignorés ; une narration placée avant toute ligne d'images forme un bloc sans image.
 */
export function partBlocks(text) {
  const blocks = []
  let cur = null
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (MARKER.test(raw)) continue
    let line = raw
    // Ligne d'images seule : tout l'intérieur, parenthèses imbriquées comprises ; sinon jusqu'à la première parenthèse fermante.
    const whole = /^\s*\((.*)\)\s*$/u.exec(line)
    const m = whole ? [line, whole[1], ''] : IMAGE_LINE.exec(line)
    if (m) {
      cur = { image: cut(one(m[1]), 300) || null, lines: [] }
      blocks.push(cur)
      line = m[2]
    }
    const said = spoken(line)
    if (!said) continue
    if (!cur) { cur = { image: null, lines: [] }; blocks.push(cur) }
    cur.lines.push(said)
  }
  return blocks.filter((b) => b.image || b.lines.length).map((b) => ({ image: b.image, narration: b.lines.join('\n') }))
}

/** La narration d'une partie, une phrase par ligne : le texte (`text`) envoyé à ElevenLabs. */
export const narrationOf = (text) => partBlocks(text).map((b) => b.narration).filter(Boolean).join('\n')
/** Caractères (points de code) de la narration d'une partie. */
export const narrationLength = (text) => len(narrationOf(text))

/**
 * Ce qui empêche de lancer ces parties (textes déjà découpés, une par partie, index à partir de 0), ou null :
 * { error: 'part_empty', part } (aucune narration) ou { error: 'part_too_long', part, max } (plus de STILLS_NARRATION_MAX caractères).
 */
export function stillsPartsIssue(texts) {
  for (const [part, t] of (texts ?? []).entries()) {
    const n = narrationLength(t)
    if (!n) return { error: 'part_empty', part }
    if (n > STILLS_NARRATION_MAX) return { error: 'part_too_long', part, max: STILLS_NARRATION_MAX }
  }
  return null
}

/** Bornes de `n` groupes contigus et non vides de `sizes`, au plus près de parts égales (même règle que `group` dans l'API). */
function groupBounds(sizes, n) {
  const total = sum(sizes)
  const cuts = []
  let at = 0
  let acc = 0
  let want = 0
  for (let k = 0; k < n - 1; k++) {
    want += total / n
    let i = at + 1
    let s = acc + sizes[at]
    const last = sizes.length - (n - 1 - k) // au moins un bloc pour chaque groupe suivant
    while (i < last && Math.abs(s + sizes[i] - want) <= Math.abs(s - want)) { s += sizes[i]; i++ }
    cuts.push(i)
    acc = s
    at = i
  }
  return [0, ...cuts, sizes.length]
}

/** `k` images réparties sur des blocs de poids `weights` (moins de blocs que d'images) : au moins une par bloc, plus forts restes. */
function spread(weights, k) {
  const W = sum(weights)
  const q = weights.map((w) => (W > 0 ? (k * w) / W : k / weights.length))
  const c = q.map((x) => Math.max(1, Math.floor(x)))
  let n = sum(c)
  const best = (ok, score) => c.reduce((b, _, i) => (ok(i) && (b < 0 || score(i) > score(b)) ? i : b), -1)
  while (n > k) { c[best((i) => c[i] > 1, (i) => c[i] - q[i])]--; n-- }
  while (n < k) { c[best(() => true, (i) => q[i] - c[i])]++; n++ }
  return c
}

/**
 * Exactement `k` images pour une partie, à partir de ses blocs (partBlocks) : [{ line, shot, w }]. `line` : la ligne d'images,
 * `shot` : un cadrage de STILLS_SHOTS (ou null), `w` : le poids de l'image (caractères de narration qu'elle illustre ; la somme
 * des poids est celle de la partie). La narration d'un bloc sans image compte pour le bloc d'images voisin.
 * - Au moins `k` blocs d'images : blocs consécutifs regroupés en `k` groupes de narration proche ; chaque image prend la ligne du
 *   premier bloc de son groupe.
 * - De 1 à k − 1 blocs : les `k` images réparties au prorata de la narration (au moins une par bloc) ; les images d'un même bloc
 *   ont des cadrages différents.
 * - Aucune ligne d'images : `scene` (voir stillsScene) pour toutes, avec des cadrages différents.
 */
export function imageSlots(blocks, k = STILLS_IMAGES_PER_PART, scene = '') {
  const groups = []
  let before = 0
  for (const b of blocks ?? []) {
    const w = len(b.narration ?? '')
    if (b.image) { groups.push({ line: b.image, w: w + before }); before = 0 } else if (groups.length) groups[groups.length - 1].w += w
    else before += w
  }
  const shot = (i) => STILLS_SHOTS[i % STILLS_SHOTS.length]
  if (!groups.length) {
    const line = cut(one(scene), 300)
    return Array.from({ length: k }, (_, i) => ({ line, shot: shot(i), w: before / k }))
  }
  if (groups.length >= k) {
    const b = groupBounds(groups.map((g) => g.w), k)
    return Array.from({ length: k }, (_, i) => ({ line: groups[b[i]].line, shot: null, w: sum(groups.slice(b[i], b[i + 1]).map((g) => g.w)) }))
  }
  const counts = spread(groups.map((g) => g.w), k)
  return groups.flatMap((g, i) => Array.from({ length: counts[i] }, (_, j) => ({ line: g.line, shot: counts[i] > 1 ? shot(j) : null, w: g.w / counts[i] })))
}

/**
 * Scène de repli d'une partie sans ligne d'images : le titre de la vidéo, son résumé (l'idée d'une vidéo ou d'un conte fait seul, sans
 * titre ni concept : la scène n'est alors pas vide) et le début du concept de la série.
 */
export function stillsScene(production, ep) {
  const title = one(ep?.title)
  const summary = cut(one(ep?.summary), 220)
  const concept = cut(one(production?.data?.concept), 160)
  const head = [title, summary].filter(Boolean).join(' : ')
  // Le résumé finit en général par un point : le concept suit alors comme une phrase, sans « . : ».
  return [head, concept].filter(Boolean).join(/[.!?…]$/u.test(head) ? ' ' : ' : ')
}

/**
 * ANCIENNE formule de la scène de repli (avant « Départ express » : titre de la vidéo et début du concept, sans le résumé). Ne sert
 * qu’à reconnaître les images faites par l’ancien code (voir legacyImagePrompt) ; jamais envoyée au modèle.
 */
export function legacyStillsScene(production, ep) {
  const title = one(ep?.title)
  const concept = cut(one(production?.data?.concept), 160)
  return [title, concept].filter(Boolean).join(' : ')
}

const sentence = (s) => {
  const t = s.replace(/[\s.;:,!?…]+$/u, '')
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : ''
}

/**
 * Texte envoyé à Nano Banana 2 pour une image : la scène (`line`, puis le cadrage `shot`), le style d'image fixe de la série
 * (STILLS_STYLE_TEXT), le contexte (série et vidéo), les interdits (aucun visage, aucun texte) et le cadre (`ratio`, sinon celui
 * de la production). Le format de l'image elle-même part à part (`aspect_ratio`). Pour une animation (`kind: 'conte'`) : style
 * CONTE_STILLS_STYLE_TEXT, personnages dessinés, ou en volume (isVolumeStyle), permis (visages compris) ; au récit « conte » (par défaut), illustration de conte pour
 * enfants, rien d’effrayant ; au récit « libre » (`data.recit`), illustration d'une histoire animée, sans public imposé.
 * Contexte : « nom de la série » : titre de la vidéo ; sans nom de série (une vidéo ou un conte fait seul), « titre » seul ; sans
 * l'un ni l'autre, rien (jamais « Sans titre » ni de guillemets vides).
 */
export function imagePrompt({ production, ep, line, shot, ratio } = {}) {
  const series = one(production?.title)
  const title = one(ep?.title)
  const named = series ? ` « ${series} »${title ? ` : ${title}` : ''}` : title ? ` « ${title} »` : ''
  return promptOf({ production, line, shot, ratio }, named)
}

/**
 * ANCIENNE formule du texte d’une image (avant « Départ express » : « Sans titre » quand la série n’a pas de nom). L’empreinte d’une
 * image (`episode_parts.text_hash`) est celle de son texte entier : les tentatives écrites par l’ancien code gardent celle de cette
 * formule. Elle ne sert qu’à les comparer au script actuel (refus pour le contenu sur un texte inchangé, image gardée par une reprise :
 * voir apps/api/src/stills.js), avec la scène de repli de legacyStillsScene ; jamais envoyée au modèle. À garder telle quelle.
 */
export function legacyImagePrompt({ production, ep, line, shot, ratio } = {}) {
  const series = one(production?.title) || 'Sans titre'
  const title = one(ep?.title)
  return promptOf({ production, line, shot, ratio }, ` « ${series} »${title ? ` : ${title}` : ''}`)
}

/** Corps commun du texte d’une image : la scène, le style, le contexte `named` (déjà mis en forme), les interdits et le cadre. */
function promptOf({ production, line, shot, ratio }, named) {
  const d = production?.data ?? {}
  const r = ratio ?? d.format?.ratio
  const scene = [sentence(cut(one(line), 300)), shot ? sentence(one(shot)) : ''].filter(Boolean).join(' ')
  const frame = r === '9:16' ? 'Cadre vertical 9:16.' : 'Cadre horizontal 16:9.'
  const volume = isVolumeStyle(d.style)
  // Animation au récit « Libre » (`data.recit`) : une histoire racontée, sans public d'enfants imposé ; le même style d'illustration.
  if (production?.kind === 'conte' && d.recit === 'libre') {
    return [
      scene,
      `Style : ${stillsStyleText('conte', d.style)}.`,
      `${volume ? 'Image' : 'Illustration'} fixe pour une histoire animée racontée${named}.`,
      `${volume ? 'Personnages stylisés en volume' : 'Personnages dessinés ou illustrés'}, jamais photoréalistes. Aucun texte, aucune lettre, aucun logo, aucun filigrane.`,
      frame,
    ].filter(Boolean).join('\n')
  }
  if (production?.kind === 'conte') {
    return [
      scene,
      `Style : ${stillsStyleText('conte', d.style)}.`,
      `${volume ? 'Image' : 'Illustration'} fixe pour un conte raconté aux enfants${named}.`,
      `${volume ? 'Personnages stylisés en volume (animaux du conte ou villageois)' : 'Personnages dessinés (animaux du conte ou personnages illustrés)'}, jamais photoréalistes, doux et rassurants ; rien d’effrayant ni de violent. Aucun texte, aucune lettre, aucun logo, aucun filigrane.`,
      frame,
    ].filter(Boolean).join('\n')
  }
  return [
    scene,
    `Style : ${STILLS_STYLE_TEXT[d.style] ?? STILLS_STYLE_TEXT.peinture}.`,
    `Image fixe pour un documentaire raconté${named}.`,
    'Aucun visage visible (personnages de dos, en silhouette, de loin ou hors champ). Aucun texte, aucune lettre, aucun logo, aucun filigrane.',
    frame,
  ].filter(Boolean).join('\n')
}

/**
 * Demandes de génération (forme de `POST /jobs`, sans `requestId` ni `production`, que le serveur ajoute) : une image Nano Banana 2
 * (une par appel, jamais au format « Auto » : toutes les images d'une vidéo ont les mêmes dimensions) et une voix ElevenLabs v3.
 */
export const stillsImageJob = ({ prompt, ratio, resolution, seed }) => ({
  kind: 'image', modelId: STILLS_ENGINE.image, prompt, ratio, resolution, count: 1, seed, outputFormat: STILLS_IMAGE_FORMAT,
})
export const stillsVoiceJob = ({ text, voice }) => ({ kind: 'audio', modelId: STILLS_ENGINE.tts, prompt: text, voice: stillsVoice(voice), language: STILLS_LANGUAGE })

/* Images échouées ---------------------------------------------------------------------------------------------------------- */

/**
 * Remplacement des images échouées (`done[p][k]` : l'image k de la partie p a réussi) par la plus proche réussie de la même partie
 * (la précédente d'abord, puis la suivante). Rend { ok: true, use, replaced } (`use[p][k]` : l'index de l'image affichée à sa place)
 * ou { ok: false, part, reason } : `'part'` (une partie sans aucune image réussie) ou `'tolerance'` (plus de `tolerance` des images
 * échouées ; `part` : la première partie touchée).
 */
export function imageSubstitutes(done, tolerance = STILLS_IMAGE_TOLERANCE) {
  const all = done.flat()
  const failed = all.filter((x) => !x).length
  for (const [p, row] of done.entries()) if (!row.some(Boolean)) return { ok: false, part: p, reason: 'part' }
  if (failed > Math.floor(tolerance * all.length + 1e-9)) return { ok: false, part: done.findIndex((row) => row.some((x) => !x)), reason: 'tolerance' }
  const use = done.map((row) => row.map((ok, k) => {
    if (ok) return k
    for (let d = 1; d < row.length; d++) {
      if (k - d >= 0 && row[k - d]) return k - d
      if (k + d < row.length && row[k + d]) return k + d
    }
    return -1 // impossible : la partie a au moins une image réussie
  }))
  return { ok: true, use, replaced: failed }
}

/* Assemblage --------------------------------------------------------------------------------------------------------------- */

const isUrl = (u) => typeof u === 'string' && u.length > 0

/** Fond chaque image plus courte que `min` ms dans sa voisine (la précédente, sinon la suivante), la plus courte d'abord. */
function mergeShort(row, min) {
  const r = row.map((x) => ({ ...x }))
  while (r.length > 1) {
    let i = -1
    for (const [j, x] of r.entries()) if (x.duration < min && (i < 0 || x.duration < r[i].duration)) i = j
    if (i < 0) break
    if (i > 0) r[i - 1].duration += r[i].duration
    else r[1].duration += r[0].duration
    r.splice(i, 1)
  }
  return r
}

/**
 * Chronologie de la vidéo : `parts` = [{ ms, voiceUrl, images: [{ url, w }] }], `ms` étant la durée mesurée de la voix (ms entières,
 * arrondie au-dessus). Chaque partie occupe `ms + GAP` (la dernière `ms + TAIL`) ; sa voix commence au début de sa fenêtre ; ses
 * images se partagent la fenêtre au prorata de `w` (en ms entières, le reste de l'arrondi à la dernière), une image de moins de
 * `minImage` ms est fondue dans sa voisine et deux images consécutives à la même adresse (image remplacée) n'en font qu'une.
 * Rend { total, images: [{ url, timestamp, duration }], audios: [{ url, timestamp, duration }] } (ms entières ; les images couvrent
 * exactement [0, total], total = Σms + (P − 1) × GAP + TAIL), ou null si une entrée manque.
 */
export function stillsTimeline(parts, { gap = STILLS_GAP_MS, tail = STILLS_TAIL_MS, minImage = STILLS_MIN_IMAGE_MS } = {}) {
  if (!Array.isArray(parts) || !parts.length) return null
  const images = []
  const audios = []
  let t = 0
  for (const [p, part] of parts.entries()) {
    const ms = Math.ceil(Number(part?.ms))
    const imgs = part?.images
    if (!(ms > 0) || !isUrl(part.voiceUrl) || !Array.isArray(imgs) || !imgs.length || !imgs.every((i) => isUrl(i?.url))) return null
    const W = ms + (p === parts.length - 1 ? tail : gap)
    audios.push({ url: part.voiceUrl, timestamp: t, duration: ms })
    const ws = imgs.map((i) => (Number(i.w) > 0 ? Number(i.w) : 0))
    const share = sum(ws) > 0 ? ws : imgs.map(() => 1)
    const total = sum(share)
    let used = 0
    const row = imgs.map((img, i) => {
      const duration = i === imgs.length - 1 ? W - used : Math.floor((W * share[i]) / total)
      used += duration
      return { url: img.url, duration }
    })
    let at = t
    for (const x of mergeShort(row, minImage)) {
      const last = images[images.length - 1]
      if (last && last.url === x.url) last.duration += x.duration
      else images.push({ url: x.url, timestamp: at, duration: x.duration })
      at += x.duration
    }
    t += W
  }
  return { total: t, images, audios }
}

/**
 * Entrées de l'outil `faceless-compose` tirées d'une chronologie (stillsTimeline) et de la durée nominale de la vidéo :
 * { images: [url], audios: [url], timeline: { image: [ms], audio: [[début, ms]] }, seconds }. Le prix ne dépend que de `seconds`.
 */
export const composeInputs = (tl, seconds) => ({
  images: tl.images.map((x) => x.url),
  audios: tl.audios.map((x) => x.url),
  timeline: { image: tl.images.map((x) => x.duration), audio: tl.audios.map((x) => [x.timestamp, x.duration]) },
  seconds,
})

/** Durée maximale (ms) acceptée par l'assemblage pour une durée nominale `seconds` : 2 × nominal + 5 s. */
export const timelineMax = (seconds) => STILLS_TIMELINE_SLACK * seconds * 1000 + STILLS_TIMELINE_EXTRA_MS

/**
 * Ce qui ne va pas dans les entrées de `faceless-compose` (un code, ou null) : `invalid_timeline` (longueurs différentes des listes
 * d'adresses, durée non entière ou nulle, voix qui se chevauchent ou dépassent la fin des images) ou `timeline_too_long` (plus de
 * timelineMax(seconds)). Les images se suivent sans trou ni chevauchement par construction (une durée par image, bout à bout).
 */
export function timelineIssue(v) {
  const tl = v?.timeline
  const int = (n, min) => Number.isInteger(n) && n >= min
  if (!tl || typeof tl !== 'object' || !Array.isArray(tl.image) || !Array.isArray(tl.audio)) return 'invalid_timeline'
  if (!Array.isArray(v.images) || !Array.isArray(v.audios) || tl.image.length !== v.images.length || tl.audio.length !== v.audios.length) return 'invalid_timeline'
  if (!tl.image.length || !tl.audio.length || !tl.image.every((ms) => int(ms, 1))) return 'invalid_timeline'
  const total = sum(tl.image)
  let end = 0
  for (const a of tl.audio) {
    if (!Array.isArray(a) || a.length !== 2 || !int(a[0], 0) || !int(a[1], 1) || a[0] < end) return 'invalid_timeline'
    end = a[0] + a[1]
  }
  if (end > total) return 'invalid_timeline'
  if (!(Number(v.seconds) > 0) || total > timelineMax(Number(v.seconds))) return 'timeline_too_long'
  return null
}

/**
 * Entrée envoyée à fal-ai/ffmpeg-api/compose : une piste d'images bout à bout et une piste de voix (silence entre deux voix), en ms.
 * { tracks: [{ id: 'images', type: 'image', keyframes: [{ timestamp, duration, url }] }, { id: 'voice', type: 'audio', keyframes }] }.
 * Le format exact est à confirmer par un premier essai réel ; s'il change, seule cette fonction change.
 */
export function composePayload(v) {
  let t = 0
  const images = v.timeline.image.map((duration, i) => { const k = { timestamp: t, duration, url: v.images[i] }; t += duration; return k })
  const voice = v.timeline.audio.map(([timestamp, duration], i) => ({ timestamp, duration, url: v.audios[i] }))
  return { tracks: [{ id: 'images', type: 'image', keyframes: images }, { id: 'voice', type: 'audio', keyframes: voice }] }
}
