/**
 * « Écrire la saison avec l’IA » (podcast, série courte, série faceless et recueil de contes) : à partir du nom, du concept (le pitch d'une série), du
 * format et des personnages (ou du narrateur et du style), le modèle de texte (le même que « Améliorer », voir enhance.js) propose un titre et un résumé pour chaque épisode.
 * Gratuit, avec ses quotas, communs à tous les `kind` (voir la route POST /productions/:id/season dans index.js). La saison n'est pas
 * enregistrée ici : le site l'intègre à son document et la sauvegarde automatique l'écrit (PATCH), comme toute autre modification.
 * Chaque `kind` qui s'écrit a son entrée dans SEASON_WRITERS : son prompt, les champs relus par la modération et les bornes de sa
 * saison (celles de `data.season`, productions.js), pour qu'une saison proposée passe la normalisation sans être coupée.
 * En bas du fichier, « Proposer une idée avec l’IA » : une seule idée de vidéo faceless ou de conte animé à la fois (IDEA_WRITERS,
 * route POST /productions/:id/idea), avec ses propres quotas.
 */
import { DRAMA_SEASON_LIMITS, FACELESS_SEASON_LIMITS, SEASON_LIMITS } from './productions.js'

export const SEASON_TIMEOUT = 90_000 // ms : 24 épisodes, près de 4 000 jetons en sortie, dépassent les 30 s d'un appel direct
export const SEASON_MIN_CONCEPT = 20 // caractères du concept (sans les espaces au bord) : en dessous, rien à écrire

export const SYSTEM_SEASON = `Tu écris la saison d'un podcast vidéo YouTube animé par deux personnes, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso).
Règles :
- Écris en français naturel, vivant et simple, comme on parle entre amis.
- Exactement le nombre d'épisodes demandé. Un sujet distinct et concret par épisode, en accord avec le concept de l'émission, et une progression sur la saison (des sujets d'entrée en matière au début, plus approfondis ensuite, un épisode de clôture à la fin).
- Titre : court et accrocheur, 70 caractères au plus, sans numéro d'épisode.
- Résumé : 1 à 2 phrases, 220 caractères au plus, qui disent ce dont parlent les deux animateurs dans l'épisode.
- N'invente pas de chiffres précis (montants, statistiques, dates) ni de personnes réelles nommées ; rien de diffamatoire, rien de sexuel, rien de violent.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

/** Animateurs pour le modèle de texte : leurs prénoms s'ils sont donnés, sinon « deux animateurs ». */
function hostsLine(hosts = []) {
  const names = hosts.map((h) => h.name.trim()).filter(Boolean)
  if (names.length >= 2) return `Deux animateurs : ${names[0]} et ${names[1]}.`
  if (names.length === 1) return `Deux animateurs, dont ${names[0]}.`
  return 'Deux animateurs.'
}

/** « Épisodes déjà faits » (`made` : [{ n, title, summary }]), à garder à leur place dans la saison ; rien sans eux. D'une longue demande, le début suffit : le site garde ces épisodes entiers (applySeason). */
const madeLines = (made, n) => {
  const kept = (made ?? []).filter((e) => e.n <= n && (e.title.trim() || e.summary.trim()))
  return kept.length
    ? ['Épisodes déjà faits, à reprendre tels quels à leur numéro ; les autres s’accordent avec eux sans les répéter :', ...kept.map((e) => `Épisode ${e.n} : ${[e.title.trim(), cut(line(e.summary), PODCAST_WRITTEN.summary)].filter(Boolean).join(' — ')}`)]
    : []
}

/**
 * Entrée du point d'accès fal (openrouter/router) pour une production podcast normalisée ({ title, data }) : nom, concept, nombre
 * d'épisodes, durée, déroulé « titre (durée) » et animateurs. `max_tokens` laisse la place à 24 épisodes.
 */
export function seasonInput(production, model) {
  const d = production.data
  const n = d.format.episodes
  const name = production.title.trim()
  const outline = d.outline
    .map((o) => ({ title: o.title.trim(), duration: o.duration.trim() }))
    .filter((o) => o.title)
    .map((o) => (o.duration ? `${o.title} (${o.duration})` : o.title))
  return {
    model,
    system_prompt: SYSTEM_SEASON,
    prompt: [
      `Émission : ${name || 'sans nom pour l’instant'}.`,
      d.format.sequences > 1
        ? `${n} épisodes d'environ ${d.format.seconds * d.format.sequences} secondes chacun : une seule question par épisode, assez riche pour tenir cette durée.`
        : `${n} épisodes très courts, ${d.format.seconds} secondes au plus chacun : une seule question ou une seule idée par épisode.`,
      hostsLine(d.hosts),
      `Déroulé de chaque épisode : ${outline.length ? outline.join(' ; ') : 'libre'}.`,
      `Concept :\n${d.concept.trim()}`,
      ...madeLines(production.made, n),
      `Écris les ${n} épisodes de la saison.`,
    ].join('\n'),
    temperature: 0.8,
    max_tokens: 4000,
  }
}

export const SYSTEM_DRAMA_SEASON = `Tu écris la saison d'une série courte (short drama) : des épisodes très courts, qui se suivent comme un feuilleton, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso).
Règles :
- Écris en français naturel, vivant et simple.
- Exactement le nombre d'épisodes demandé, qui racontent une seule histoire, en accord avec le pitch, avec les personnages et les décors donnés (pas d'autre personnage principal). La tension monte sur la saison ; le dernier épisode la conclut.
- Chaque épisode : une accroche dès les premières secondes, un rebondissement, et une fin en suspens qui donne envie de voir le suivant.
- Titre : court et accrocheur, 60 caractères au plus, sans numéro d'épisode.
- Résumé : 1 à 2 phrases, 200 caractères au plus, qui disent ce qui arrive et comment l'épisode se termine.
- N'invente pas de personnes réelles nommées ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

// « Karim (le chef) ; Mama » : noms donnés seulement, rôle ou description entre parenthèses s'il y en a un.
const named = (items, detail) => items
  .map((it) => ({ name: it.name.trim(), more: detail(it).trim() }))
  .filter((it) => it.name)
  .map((it) => (it.more ? `${it.name} (${it.more})` : it.name))

/**
 * Entrée du point d'accès fal (openrouter/router) pour une série courte normalisée ({ title, data }) : nom, nombre d'épisodes, durée
 * et cadre, personnages « nom (rôle) », décors « nom (description) », pitch. `max_tokens` laisse la place à 30 épisodes.
 */
export function dramaSeasonInput(production, model) {
  const d = production.data
  const n = d.format.episodes
  const name = production.title.trim()
  const cast = named(d.cast, (c) => c.role)
  const sets = named(d.sets, (s) => s.desc)
  return {
    model,
    system_prompt: SYSTEM_DRAMA_SEASON,
    prompt: [
      `Série : ${name || 'sans nom pour l’instant'}.`,
      `${n} épisodes d'environ ${d.format.seconds} secondes chacun, ${d.format.ratio === '9:16' ? 'en vertical 9:16, pour le téléphone' : 'en 16:9'}.`,
      `Personnages : ${cast.length ? cast.join(' ; ') : 'à inventer'}.`,
      `Décors : ${sets.length ? sets.join(' ; ') : 'libres'}.`,
      `Pitch :\n${d.concept.trim()}`,
      ...madeLines(production.made, n),
      `Écris les ${n} épisodes de la saison.`,
    ].join('\n'),
    temperature: 0.8,
    max_tokens: 5000,
  }
}

export const SYSTEM_FACELESS_SEASON = `Tu écris les vidéos d'une série YouTube « faceless » : des documentaires racontés par une voix off, sans aucun visage à l'écran, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso).
Règles :
- Écris en français clair et vivant, avec un ton de conteur.
- Exactement le nombre de vidéos demandé. Un sujet distinct et concret par vidéo (un personnage, un lieu, un événement, une idée), en accord avec le concept de la série, jamais deux fois le même ; une progression d'une vidéo à l'autre.
- Titre : court et accrocheur, comme un titre YouTube, 70 caractères au plus, sans numéro de vidéo.
- Résumé : 1 à 2 phrases, 220 caractères au plus, qui disent ce que raconte la voix off et ce qui accroche dès le début.
- Personnages historiques et faits établis : oui. Pas de chiffre ni de date dont tu n'es pas sûr ; pas de personne vivante nommée ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

// Styles visuels d'une série faceless, pour le modèle de texte : libellés de FACELESS.styles (apps/web/src/components/project/examples.js).
const FACELESS_STYLE_NAMES = {
  peinture: 'Peinture historique (tableaux animés, lumière dorée)',
  gravure: 'Gravure ancienne (encre et papier jauni, traits fins)',
  cinema: 'Cinéma réaliste (images de film, désert et foules)',
  anim2d: 'Animation 2D (aplats de couleurs, personnages de dos)',
  papier: 'Papier découpé (collages en couches, motifs bogolan)',
}

/**
 * Le narrateur en une ligne : sa voix décrite (« une voix grave de conteur »), ou `fallback` (« une voix de conteur » par défaut). Son
 * ancien prénom (`name`) n'est plus repris.
 */
export function narratorLine(narrator = {}, fallback = 'une voix de conteur') {
  const voice = String(narrator.voice ?? '').trim()
  return voice ? `une voix ${voice}` : fallback
}

/**
 * Entrée du point d'accès fal (openrouter/router) pour une série faceless normalisée ({ title, data }) : nom, nombre de vidéos, durée
 * et cadre, narrateur, style visuel, déroulé « titre (durée) », concept. La clé de la réponse reste `episodes` (parseSeason est commun).
 */
export function facelessSeasonInput(production, model) {
  const d = production.data
  const n = d.format.episodes
  const name = production.title.trim()
  const outline = d.outline
    .map((o) => ({ title: o.title.trim(), duration: o.duration.trim() }))
    .filter((o) => o.title)
    .map((o) => (o.duration ? `${o.title} (${o.duration})` : o.title))
  return {
    model,
    system_prompt: SYSTEM_FACELESS_SEASON,
    prompt: [
      `Série : ${name || 'sans nom pour l’instant'}.`,
      `${n} vidéos d'environ ${d.format.minutes} minutes chacune, ${d.format.ratio === '9:16' ? 'en vertical 9:16, pour le téléphone' : 'en 16:9, pour YouTube'}.`,
      `Voix off : ${narratorLine(d.narrator)}.`,
      `Style visuel : ${FACELESS_STYLE_NAMES[d.style] ?? FACELESS_STYLE_NAMES.peinture}.`,
      `Déroulé de chaque vidéo : ${outline.length ? outline.join(' ; ') : 'libre'}.`,
      `Concept :\n${d.concept.trim()}`,
      `Écris les ${n} vidéos de la série.`,
    ].join('\n'),
    temperature: 0.8,
    max_tokens: 4000,
  }
}

export const SYSTEM_CONTE_SEASON = `Tu écris les contes d'un recueil de « contes animés » : des histoires racontées par la voix d'un conteur sur des illustrations, pour les enfants et les familles d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso).
Règles :
- Écris en français simple, chaleureux et imagé, comme un conteur à la veillée sous le grand arbre du village.
- Exactement le nombre de contes demandé. Une histoire complète et distincte par conte, jamais deux fois la même, en accord avec le concept du recueil. Invente des contes originaux dans l'esprit de la tradition orale : Leuk le lièvre malin, Bouki l'hyène gourmande, Kacou Ananzè l'araignée, la tortue patiente, le vieux baobab, le griot, les enfants du village.
- Chaque conte a un héros, une épreuve et une morale simple (le partage, la patience, l'honnêteté, le respect des anciens, l'entraide) ; la ruse sert la sagesse, jamais la méchanceté.
- Titre : court et évocateur, 70 caractères au plus, sans numéro de conte.
- Résumé : 1 à 2 phrases, 220 caractères au plus : le héros, ce qui lui arrive et la morale du conte.
- Pour les enfants : rien d'effrayant, de violent, de cruel ni de sexuel ; personne ne meurt ni n'est blessé ; pas de personne réelle nommée ; ne reprends pas mot pour mot un conte déjà publié.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

// Styles d'illustration d'un conte animé, pour le modèle de texte : libellés de CONTE.styles (apps/web/src/components/project/examples.js).
const CONTE_STYLE_NAMES = {
  dessin2d: 'Dessin animé 2D (contours nets, couleurs vives)',
  anime: 'Animé japonais (grands yeux, lumières spectaculaires)',
  chibi: 'Chibi (petits personnages à grosse tête, adorables)',
  bd: 'Bande dessinée (encre épaisse, couleurs franches)',
  retro: 'Cartoon rétro (vieux papier, couleurs passées)',
  dessin3d: 'Dessin animé 3D (personnages en volume, lumière chaude)',
  pate: 'Pâte à modeler (figurines modelées à la main)',
  aquarelle: 'Aquarelle (livre d’images, couleurs chaudes et douces)',
  album: 'Album illustré (traits ronds, couleurs vives, savane et village)',
  decoupage: 'Papier découpé (personnages en papier, motifs de pagne wax)',
  pastel: 'Craies pastel (textures poudrées, lumière du soir)',
  ombres: 'Théâtre d’ombres (silhouettes devant un ciel orangé)',
}

/**
 * Entrée du point d'accès fal (openrouter/router) pour un recueil de contes animés normalisé ({ title, data }) : nom, nombre de
 * contes, durée et cadre, conteur, style des illustrations, déroulé « titre (durée) », concept. La clé de la réponse reste `episodes`.
 */
export function conteSeasonInput(production, model) {
  const d = production.data
  const n = d.format.episodes
  const name = production.title.trim()
  const outline = d.outline
    .map((o) => ({ title: o.title.trim(), duration: o.duration.trim() }))
    .filter((o) => o.title)
    .map((o) => (o.duration ? `${o.title} (${o.duration})` : o.title))
  return {
    model,
    system_prompt: SYSTEM_CONTE_SEASON,
    prompt: [
      `Recueil : ${name || 'sans nom pour l’instant'}.`,
      `${n} contes d'environ ${d.format.minutes} minutes chacun, ${d.format.ratio === '9:16' ? 'en vertical 9:16, pour le téléphone' : 'en 16:9, pour YouTube'}.`,
      `Conteur : ${narratorLine(d.narrator)}.`,
      `Style des illustrations : ${CONTE_STYLE_NAMES[d.style] ?? CONTE_STYLE_NAMES.aquarelle}.`,
      `Déroulé de chaque conte : ${outline.length ? outline.join(' ; ') : 'libre'}.`,
      `Concept :\n${d.concept.trim()}`,
      `Écris les ${n} contes du recueil.`,
    ].join('\n'),
    temperature: 0.8,
    max_tokens: 4000,
  }
}

/** Une ligne : caractères de contrôle et invisibles retirés, espaces resserrés, sans « @ » (aucune pièce jointe visée). */
const line = (v) => (typeof v === 'string' ? v.replace(/\p{C}/gu, ' ').replace(/@/g, ' ').replace(/\s+/g, ' ').trim() : '')
// Guillemets d'encadrement : une paire ouvrante et fermante autour de tout le texte (l'apostrophe d'un mot n'est jamais touchée).
// Si l'intérieur contient encore l'un des deux signes, ce sont deux citations (« Le thé » contre « le café ») : rien n'est retiré.
const QUOTES = [['"', '"'], ['«', '»'], ['“', '”'], ['„', '“'], ['‘', '’'], ["'", "'"]]
function unquote(s) {
  for (const [a, b] of QUOTES) {
    if (s.length < a.length + b.length || !s.startsWith(a) || !s.endsWith(b)) continue
    const inner = s.slice(a.length, -b.length)
    return inner.includes(a) || inner.includes(b) ? s : inner.trim()
  }
  return s
}
/** Coupé à `max` points de code, à un espace si possible (pas au milieu d'un mot), terminé par « … ». */
function cut(s, max) {
  const cps = [...s]
  if (cps.length <= max) return s
  const head = cps.slice(0, max - 1).join('')
  const at = head.lastIndexOf(' ')
  return `${(at > head.length / 2 ? head.slice(0, at) : head).replace(/[\s,;:.–—-]+$/u, '')}…`
}
// « Épisode 3 : », « Ep. 3 - », « Vidéo 3 : » (série faceless) ou « Conte 3 : », « Histoire 3 : » (recueil de contes) en tête :
// retiré, le numéro est affiché à part.
const NUMBERED = /^(?:épisode|ep\.?|vid[ée]o)\s*\d+\s*[:.–—-]\s*/iu
// Recueil de contes : « Conte 3 : » et « Histoire 4 - » sont aussi des numéros (seulement là, un titre de série peut commencer par « Histoire »).
export const NUMBERED_CONTE = /^(?:épisode|ep\.?|vid[ée]o|conte|histoire)\s*\d+\s*[:.–—-]\s*/iu
const clean = (v, max, numbered) => cut(unquote(unquote(line(v)).replace(numbered, '')), max)
/**
 * Un titre proposé par le modèle de texte hors d'une saison (celui d'une vidéo ou d'un conte, rendu avec son script : voir parseScript
 * dans episodes.js), nettoyé comme ceux d'une saison : une ligne, sans « @ » ni guillemets d'encadrement ni numéro en tête, `max`
 * points de code au plus. Vide si rien d'utilisable.
 */
export const cleanTitle = (v, max, numbered = NUMBERED) => clean(v, max, numbered)

/**
 * Saison tirée de la réponse : l'objet JSON (même entouré de texte ou de ```), {"episodes": [{"title", "summary"}]}. Chaque épisode :
 * une ligne sans caractère de contrôle ni « @ » ni guillemets d'encadrement, titre de `limits.title` et résumé de `limits.summary`
 * au plus (coupés à un espace si possible) ; ceux dont le titre ou le résumé est vide sont ignorés. Les `n` premiers sont gardés
 * (`limits.episodes` au plus), numérotés ep1…epn. Rend null si la réponse est coupée (`partial`), illisible ou compte moins de `n`
 * épisodes. `limits` : les bornes de la saison du `kind` (celles du podcast par défaut) ; `numbered` : les numéros retirés en tête
 * (NUMBERED par défaut, NUMBERED_CONTE pour le recueil de contes).
 */
export function parseSeason(output, { n, partial = false, limits = PODCAST_WRITTEN, numbered = NUMBERED } = {}) {
  if (partial || !(n >= 1)) return null
  const raw = String(output ?? '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let data
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!data || typeof data !== 'object' || !Array.isArray(data.episodes)) return null
  const season = []
  for (const e of data.episodes) {
    if (season.length >= Math.min(n, limits.episodes)) break
    if (!e || typeof e !== 'object') continue
    const title = clean(e.title, limits.title, numbered)
    const summary = clean(e.summary, limits.summary, numbered)
    if (title && summary) season.push({ id: `ep${season.length + 1}`, title, summary })
  }
  return season.length === n ? season : null
}

/**
 * Les `kind` dont la saison s'écrit avec l'IA : `input(production, model)`, l'entrée du modèle de texte ; `screened(production)`, les
 * textes relus par la modération avant tout envoi (nom, concept et tout ce que l'utilisateur a écrit et qui part dans le prompt) ;
 * `limits`, les bornes de la saison et `numbered`, les numéros retirés en tête (parseSeason). Un `kind` absent ne s'écrit pas (400 not_writable).
 */
// Ce que l'IA écrit reste court (résumé de 220 caractères, 200 pour la série) ; la demande de l'utilisateur, elle, peut aller à BRIEF_CHARS.
export const NARRATED_WRITTEN = { ...FACELESS_SEASON_LIMITS, summary: 220 }
export const PODCAST_WRITTEN = { ...SEASON_LIMITS, summary: 220 }
export const DRAMA_WRITTEN = { ...DRAMA_SEASON_LIMITS, summary: 200 }
// Série racontée par une voix off (faceless, conte) : nom, concept, déroulé et voix décrite du narrateur (ou du conteur).
const narratedScreened = ({ title, data: d }) => [title, d.concept, ...d.outline.flatMap((o) => [o.title, o.duration]), d.narrator.voice]
export const SEASON_WRITERS = {
  podcast: {
    input: seasonInput,
    limits: PODCAST_WRITTEN,
    screened: ({ title, data: d }) => [title, d.concept, ...d.outline.flatMap((o) => [o.title, o.duration]), ...d.hosts.map((h) => h.name)],
  },
  drama: {
    input: dramaSeasonInput,
    limits: DRAMA_WRITTEN,
    screened: ({ title, data: d }) => [title, d.concept, ...d.cast.flatMap((c) => [c.name, c.role]), ...d.sets.flatMap((s) => [s.name, s.desc])],
  },
  faceless: {
    input: facelessSeasonInput,
    limits: NARRATED_WRITTEN,
    screened: narratedScreened,
  },
  conte: {
    input: conteSeasonInput,
    limits: NARRATED_WRITTEN,
    numbered: NUMBERED_CONTE,
    screened: narratedScreened,
  },
}

/* Une idée à la fois (vidéo faceless et conte animé) -------------------------------------------------------------------------- */

export const IDEA_TIMEOUT = 30_000 // ms : une seule idée, quelques dizaines de jetons en sortie (le délai d'un appel direct)

export const SYSTEM_FACELESS_IDEA = `Tu proposes l'idée d'une vidéo YouTube « faceless » : un documentaire raconté par une voix off, sans aucun visage à l'écran, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso).
Règles :
- Écris en français clair et vivant, avec un ton de conteur.
- Une seule idée : un sujet concret (un personnage, un lieu, un événement, une idée), en accord avec le concept de la série s'il est donné.
- Différente de chacune des vidéos déjà faites, s'il y en a : jamais le même sujet, ni le même angle.
- Titre : court et accrocheur, comme un titre YouTube, 70 caractères au plus, sans numéro de vidéo.
- Résumé : 1 à 2 phrases, 220 caractères au plus, qui disent ce que raconte la voix off et ce qui accroche dès le début.
- Personnages historiques et faits établis : oui. Pas de chiffre ni de date dont tu n'es pas sûr ; pas de personne vivante nommée ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

export const SYSTEM_CONTE_IDEA = `Tu proposes l'idée d'un « conte animé » : une histoire racontée par la voix d'un conteur sur des illustrations, pour les enfants et les familles d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso).
Règles :
- Écris en français simple, chaleureux et imagé, comme un conteur à la veillée sous le grand arbre du village.
- Une seule idée : un conte original dans l'esprit de la tradition orale (Leuk le lièvre malin, Bouki l'hyène gourmande, Kacou Ananzè l'araignée, la tortue patiente, le vieux baobab, le griot, les enfants du village), en accord avec le concept du recueil s'il est donné.
- Le conte a un héros, une épreuve et une morale simple (le partage, la patience, l'honnêteté, le respect des anciens, l'entraide) ; la ruse sert la sagesse, jamais la méchanceté.
- Différente de chacun des contes déjà faits, s'il y en a : un autre héros ou une autre épreuve, et une autre morale.
- Titre : court et évocateur, 70 caractères au plus, sans numéro de conte.
- Résumé : 1 à 2 phrases, 220 caractères au plus : le héros, ce qui lui arrive et la morale du conte.
- Pour les enfants : rien d'effrayant, de violent, de cruel ni de sexuel ; personne ne meurt ni n'est blessé ; pas de personne réelle nommée ; ne reprends pas mot pour mot un conte déjà publié.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

// Animation au récit « Libre » (`data.recit`, voir productions.js) : une histoire racontée par un narrateur, sans morale imposée ni
// public d'enfants imposé. Même contrat de réponse que les autres.
export const SYSTEM_LIBRE_IDEA = `Tu proposes l'idée d'un épisode d'animation : une histoire racontée par la voix d'un narrateur sur des images dessinées, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso).
Règles :
- Écris en français clair, vivant et imagé.
- Une seule idée : une histoire originale et complète (un personnage, ce qu'il veut, ce qui l'en empêche), en accord avec le concept de la série s'il est donné.
- Différente de chacun des épisodes déjà faits, s'il y en a : une autre histoire, avec un autre problème.
- Titre : court et évocateur, 70 caractères au plus, sans numéro d'épisode.
- Résumé : 1 à 2 phrases, 220 caractères au plus : le personnage, ce qui lui arrive et ce qui est en jeu.
- Pas de personne réelle nommée ; rien de sexuel ni de haineux, pas de violence détaillée ou gratuite ; ne reprends pas mot pour mot une histoire déjà publiée.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Réponds uniquement par un objet JSON, sans texte autour :
{"episodes": [{"title": "…", "summary": "…"}]}`

// Les mots de chaque `kind` raconté pour le prompt d'une idée (voir ideaInput) ; `libre` : l'animation au récit « Libre ».
const IDEA_WORDS = {
  faceless: {
    system: SYSTEM_FACELESS_IDEA, series: 'Série', one: (m) => `Une vidéo d'environ ${m} minutes`, voice: 'Voix off', style: 'Style visuel', styles: FACELESS_STYLE_NAMES,
    fallback: 'peinture', done: 'Vidéos déjà faites (ne reprends aucun de ces sujets)', ask: 'Propose l\'idée d\'une nouvelle vidéo.',
  },
  conte: {
    system: SYSTEM_CONTE_IDEA, series: 'Recueil', one: (m) => `Un conte d'environ ${m} minutes`, voice: 'Conteur', style: 'Style des illustrations', styles: CONTE_STYLE_NAMES,
    fallback: 'aquarelle', done: 'Contes déjà faits (ne reprends aucune de ces histoires)', ask: 'Propose l\'idée d\'un nouveau conte.',
  },
  libre: {
    system: SYSTEM_LIBRE_IDEA, series: 'Série', one: (m) => `Un épisode d'environ ${m} minutes`, voice: 'Narrateur', style: 'Style des illustrations', styles: CONTE_STYLE_NAMES,
    fallback: 'aquarelle', done: 'Épisodes déjà faits (ne reprends aucune de ces histoires)', ask: 'Propose l\'idée d\'un nouvel épisode.', narrator: 'une voix de narrateur',
  },
}

/** Les unités déjà dans la saison, une par ligne : « Titre : résumé », le titre seul ou le résumé seul (celles sans texte sont omises) ; d'une longue demande, le début suffit. */
const doneUnits = (season) => season
  .map((e) => ({ title: line(e.title), summary: cut(line(e.summary), NARRATED_WRITTEN.summary) }))
  .filter((e) => e.title || e.summary)
  .map((e) => `- ${e.title && e.summary ? `${e.title} : ${e.summary}` : e.title || e.summary}`)

/**
 * Entrée du point d'accès fal (openrouter/router) pour proposer UNE idée de vidéo faceless ou de conte animé à partir de la production
 * normalisée ({ kind, title, data }) : durée et cadre, narrateur (ou conteur), style, et les unités déjà dans la saison, pour ne pas
 * les répéter. Le nom et le concept, facultatifs, ne sont cités que s'ils existent (jamais de ligne vide). La clé de la réponse reste
 * `episodes`, avec une seule entrée (parseSeason, n = 1).
 */
export function ideaInput(production, model) {
  const d = production.data
  const w = IDEA_WORDS[production.kind === 'conte' && d.recit === 'libre' ? 'libre' : production.kind]
  const name = line(production.title)
  const concept = d.concept.trim()
  const done = doneUnits(d.season)
  return {
    model,
    system_prompt: w.system,
    prompt: [
      ...(name ? [`${w.series} : ${name}.`] : []),
      `${w.one(d.format.minutes)}, ${d.format.ratio === '9:16' ? 'en vertical 9:16, pour le téléphone' : 'en 16:9, pour YouTube'}.`,
      `${w.voice} : ${narratorLine(d.narrator, w.narrator)}.`,
      `${w.style} : ${w.styles[d.style] ?? w.styles[w.fallback]}.`,
      ...(concept ? [`Concept :\n${concept}`] : []),
      ...(done.length ? [`${w.done} :\n${done.join('\n')}`] : []),
      w.ask,
    ].join('\n'),
    temperature: 0.9,
    max_tokens: 400,
  }
}

/**
 * Les `kind` pour lesquels l'IA propose une idée à la fois (POST /productions/:id/idea, voir index.js) : `input(production, model)` ;
 * `screened(production)`, les textes relus par la modération avant tout envoi (tout ce que l'utilisateur a écrit et qui part dans le
 * prompt : nom, concept, voix décrite, titres et résumés déjà dans la saison) ; `limits` et `numbered`, comme SEASON_WRITERS. Un
 * `kind` absent n'en reçoit pas (400 not_writable).
 */
const ideaScreened = ({ title, data: d }) => [title, d.concept, d.narrator.voice, ...d.season.flatMap((e) => [e.title, e.summary])]
export const IDEA_WRITERS = {
  faceless: { input: ideaInput, limits: NARRATED_WRITTEN, screened: ideaScreened },
  conte: { input: ideaInput, limits: NARRATED_WRITTEN, numbered: NUMBERED_CONTE, screened: ideaScreened },
}

/** L'idée tirée de la réponse : { title, summary } (parseSeason avec une seule unité, mêmes nettoyages et mêmes bornes), ou null. */
export function parseIdea(output, { partial = false, limits, numbered } = {}) {
  const season = parseSeason(output, { n: 1, partial, limits, numbered })
  return season ? { title: season[0].title, summary: season[0].summary } : null
}
