/**
 * « Générer l'épisode N » (podcast, série courte, vidéo faceless, conte animé et pub produit). Un épisode a un script (D1, table `episodes`,
 * migration 0016), écrit par l'utilisateur ou par l'IA (gratuit, sous quota), puis une génération payante qui le découpe en clips
 * (modèle vidéo à son natif choisi par l'utilisateur, voir @studio/catalog/episodes) assemblés automatiquement par des fusions
 * `video-project-editor`.
 *
 * Argent : chaque clip et chaque fusion est une génération ordinaire (débit, remboursement si elle échoue, suivi, copie dans R2, ligne
 * dans Créations). Tous les clips d'une exécution et toutes ses fusions (0,4 cauri chacune) sont réservés ensemble par le Durable
 * Object du compte (`/job/reserve-many`, tout ou rien), puis les clips sont envoyés dans la même requête ; aucune lecture ne débite
 * plus tard. Une fusion part quand ses entrées sont prêtes (webhook de fal, réveil du compte ou lecture des épisodes) et prend alors sa
 * réservation (`hold`) ; les réservations jamais prises sont remboursées dès que l'exécution s'arrête (échec, vidéo prête, production
 * supprimée).
 *
 * Exécution (`run_id`) : figée (modèle, résolution, format, durée). Chaque tentative d'un clip `p<i>` ou d'une fusion `m<k>` a sa ligne
 * dans `episode_parts`, écrite avant la réservation (INSERT OR IGNORE), et sa clé de demande `ep.<run>.<slot>.a<n>` : une même
 * tentative ne part jamais deux fois. Toute écriture d'état est conditionnée à `run_id` et `request_id` (la demande qui a lancé ou repris
 * l'exécution) : une lecture en retard n'écrase jamais une reprise. Après un échec, une reprise (même modèle, résolution et durée) ne
 * paie que les clips échoués, annulés ou absents de R2, et les fusions à refaire ; les clips réussis restent payés et visibles.
 *
 * Podcast en plusieurs séquences (`format.sequences`) : autant de clips. Une fois prêt, une seule séquence peut être refaite (`redo`) :
 * nouvelle tentative de son clip et nouvelle fusion, dans la même exécution. La vidéo d'avant reste sur la ligne (`video_job_id`) et
 * l'épisode y revient si le clip échoue (voir redoing).
 */
import {
  EPISODE_DEFAULT_MODEL, EPISODE_KINDS, EPISODE_LIMITS, MERGE_TOOL, allowedSeconds, defaultResolution, episodeModelView, episodeModelsFor,
  EPISODE_FILES_MAX, PODCAST_SEQUENCES, episodePlan, episodeSeconds, sequencesOf, fileCaps, findEpisodeModel, isDirect, isNarrated, mergeCost, promptLimit, scriptMax, stillsSecondsFor, isOwnRequest, isToldScript,
} from '@studio/catalog/episodes'
import {
  STILLS_CHARS_PER_SEC, STILLS_ENGINE, STILLS_IMAGES_PER_PART, STILLS_NARRATION_MAX, STILLS_NARRATION_TARGET, STILLS_PART_SECS, clipStyleText,
  isStills, isVolumeStyle, stillsStyleText,
} from '@studio/catalog/stills'
import { englishPairs, inEnglish } from './english.js'
import { REQUEST_KEY, createJob, draftOf, prepareJob, providerReady, settled, submitJob } from './createJob.js'
import { SUBMIT_DEADLINE, advanceJob, isActive } from './jobs.js'
import { isBlocked } from './moderation.js'
import { FAL_FILE } from './pricing.js'
import { BRIEF_CHARS } from '@studio/catalog/text'
import { CONTE_SEASON_LIMITS, DRAMA_SEASON_LIMITS, FACELESS_SEASON_LIMITS, SEASON_LIMITS, getProduction } from './productions.js'
import { cleanTitle } from './season.js'
import { storeOutputs } from './storage.js'
import { advanceStills, generateStills, stillsDone, stillsModels, stillsQuotesFor, stillsRunState, stillsViewOf } from './stills.js'

export const SCRIPT_MAX = EPISODE_LIMITS.script
export const SCRIPT_TIMEOUT = 90_000 // ms : un script de 6 000 caractères dépasse les 30 s d'un appel direct
// ms : script « Images + voix off » de 8 ou 10 min (jusqu'à 12 000 caractères) ; PROVISOIRE, à mesurer. Trop court : deux appels
// parallèles coupés sur le déroulé.
export const SCRIPT_TIMEOUT_STILLS = 150_000
export const ACTIVE = ['busy', 'assembling'] // une exécution en cours : pas de seconde exécution, pas de suppression de la production
const POLL_EVERY = 60_000 // la lecture ne relit les générations chez le fournisseur qu'au plus une fois par minute (webhook et réveil font le reste)
export const LOST_AFTER = SUBMIT_DEADLINE + 60_000 // tentative écrite dans D1 mais jamais réservée (Worker arrêté entre les deux) : perdue, sans débit
// Vidéo finale terminée chez le fournisseur mais jamais copiée dans R2 (fichier trop gros pour la mémoire, adresse expirée) : passé ce
// délai, l'épisode échoue (`store_failed`) au lieu de rester « en assemblage » ; la relance ne refait que la dernière génération.
export const STORE_GIVE_UP = 24 * 3_600_000
const round = (n) => Math.round(n * 10) / 10
const num = (v, fallback) => (Number(v) > 0 ? Number(v) : fallback)

/**
 * Plafonds réglables : MAX_EPISODE_COST (devis d'un épisode, cauris), MAX_EPISODE_PARTS (clips d'épisode actifs par compte), MAX_JOB_COST
 * (un clip), MAX_EPISODE_SLOTS (générations d'épisode actives par compte pour une vidéo « Images + voix off », 80 par défaut).
 */
export const episodeLimits = (env) => ({
  cost: num(env.MAX_EPISODE_COST, EPISODE_LIMITS.cost), parts: num(env.MAX_EPISODE_PARTS, EPISODE_LIMITS.parts), job: num(env.MAX_JOB_COST, 600), script: SCRIPT_MAX,
  stills: num(env.MAX_EPISODE_SLOTS, EPISODE_LIMITS.stills),
})
export const generable = (kind) => EPISODE_KINDS.includes(kind)
export const out = (status, body) => ({ status, body })

/* Script ------------------------------------------------------------------------------------------------------------------- */

/** Script tel qu'il est gardé : retours à la ligne unifiés, caractères de contrôle retirés (sauf retour à la ligne et tabulation). */
export const cleanScript = (v) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '') : '')
export const scriptLength = (s) => [...s].length

// « [Partie 2] », « Partie 2 : », « ## Partie 2 » seuls sur leur ligne : les marqueurs que l'IA écrit, et que l'utilisateur peut écrire.
const MARKER = /^[ \t]*(?:#{1,6}[ \t]*)?\[?[ \t]*partie[ \t]+(\d{1,2})[ \t]*\]?[ \t]*[:.–—-]?[ \t]*$/iu

/** Un script écrit pour plusieurs clips : il porte au moins deux marqueurs. */
export const isMultiPart = (script) => String(script ?? '').split('\n').filter((l) => MARKER.test(l)).length > 1

/** `units` répartis en `weights.length` groupes contigus, non vides, au prorata des caractères (poids : durées des clips). */
function group(units, weights, sep) {
  const n = weights.length
  const size = units.map((u) => u.length + sep.length)
  const total = size.reduce((a, b) => a + b, 0)
  const W = weights.reduce((a, b) => a + b, 0)
  const cuts = []
  let at = 0
  let acc = 0
  let want = 0
  for (let k = 0; k < n - 1; k++) {
    want += (weights[k] / W) * total
    let i = Math.max(at + 1, cuts.length ? cuts[cuts.length - 1] + 1 : 1)
    let sum = acc + size.slice(at, i).reduce((a, b) => a + b, 0)
    const last = units.length - (n - 1 - k) // au moins une unité pour chaque groupe suivant
    while (i < last && Math.abs(sum + size[i] - want) <= Math.abs(sum - want)) { sum += size[i]; i++ }
    cuts.push(i)
    acc = sum
    at = i
  }
  const bounds = [0, ...cuts, units.length]
  return weights.map((_, k) => units.slice(bounds[k], bounds[k + 1]).join(sep).trim())
}

/**
 * Le script découpé en une partie par clip (`weights` : durées des clips). Marqueurs « Partie k » au bon nombre, dans l'ordre : leurs
 * sections. Sinon paragraphes (puis phrases, puis mots s'il en manque) répartis au prorata des caractères selon les durées.
 * null si le script est trop court pour autant de clips.
 */
export function splitScript(script, weights) {
  const n = weights.length
  const lines = cleanScript(script).split('\n')
  const marks = lines.map((l, i) => [i, MARKER.exec(l)]).filter(([, m]) => m)
  if (n >= 1 && marks.length === n && marks.every(([, m], k) => Number(m[1]) === k + 1)) {
    const sections = marks.map(([at], k) => lines.slice(at + 1, k + 1 < n ? marks[k + 1][0] : lines.length).join('\n').trim())
    const head = lines.slice(0, marks[0][0]).join('\n').trim()
    if (head) sections[0] = `${head}\n${sections[0]}`.trim()
    if (sections.every(Boolean)) return sections
  }
  const body = lines.filter((l) => !MARKER.test(l)).join('\n').trim()
  if (!body || n < 1) return null
  let units = body.split(/\n[ \t]*\n+/).map((s) => s.trim()).filter(Boolean)
  let sep = '\n\n'
  if (units.length < n) { units = units.flatMap((u) => u.split(/\n+|(?<=[.!?…])[ \t]+/u)).map((s) => s.trim()).filter(Boolean); sep = '\n' }
  if (units.length < n) { units = body.split(/\s+/).filter(Boolean); sep = ' ' }
  if (units.length < n) return null
  return group(units, weights, sep)
}

/* Texte de chaque clip ------------------------------------------------------------------------------------------------------ */

// Plateaux du podcast (identifiants de PODCAST_STUDIOS, libellés de PODCAST.studios dans apps/web/src/components/project/examples.js).
const STUDIOS = {
  salon: 'un salon : table basse, deux micros, thé à la menthe',
  radio: 'un studio radio : micros sur bras, néons bleus, insonorisation',
  maquis: 'un maquis le soir : terrasse, guirlandes, chaises en plastique',
  bureau: 'un bureau moderne : bois clair, plantes, grande fenêtre',
  tv: 'un plateau TV : fond LED, bureau en arc, deux caméras',
  scene: 'une scène de conférence : tapis rond rouge, grand écran, deux fauteuils, projecteurs',
}
/** Une ligne : caractères de contrôle et invisibles retirés, espaces resserrés, sans « @ » (aucune référence citée). */
export const one = (v) => (typeof v === 'string' ? v.replace(/\p{C}/gu, ' ').replace(/@/g, ' ').replace(/\s+/g, ' ').trim() : '')
/** Un texte sur plusieurs lignes : mêmes règles, retours à la ligne gardés. */
const tidy = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[^\P{C}\n]/gu, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
const body = (v) => tidy(String(v ?? '').replace(/@/g, ' '))
// Série faceless et conte animé (identifiants de FACELESS_MUSIC et CONTE_MUSIC, libellés de FACELESS.music et CONTE.music dans
// examples.js). Styles visuels : clipStyleText (clips animés) et stillsStyleText (images fixes), dans @studio/catalog/stills.
const FACELESS_MUSIC_TEXT = {
  kora: 'kora et percussions, calme, plus épique sur les moments forts',
  orchestre: 'orchestre épique, cordes et tambours, comme au cinéma',
  balafon: 'balafon doux et léger',
  none: null, // pas de musique : la voix off seule
}
const CONTE_MUSIC_TEXT = {
  kora: 'kora douce et calebasse, comme à la veillée',
  balafon: FACELESS_MUSIC_TEXT.balafon,
  djembe: 'djembé doux et chants de veillée, très léger',
  none: null, // pas de musique : la voix du conteur seule
}
/** Le narrateur (ou le conteur) d'une série racontée en une ligne : sa voix décrite (« une voix grave de conteur »), null sans elle. Son ancien prénom (`name`) n'est plus repris. */
function narrator(n = {}) {
  const voice = one(n.voice)
  return voice ? `une voix ${voice}` : null
}
const listed = (items, detail) => items.map((it) => ({ name: one(it.name), more: one(detail(it)) })).filter((it) => it.name).map((it) => (it.more ? `${it.name} (${it.more})` : it.name))
const frame = (ratio) => (ratio === '9:16' ? 'au format vertical (9:16), pour le téléphone' : 'au format horizontal (16:9)')

/** Les fichiers joints, cités dans leur ordre ; `images` : faux quand le contexte les cite déjà (personnages, décors, animateurs). */
function filesLines(files, images) {
  const cite = (kind, name) => files.filter((f) => f.kind === kind).map((_, i) => `@${name}${i + 1}`).join(', ')
  const shown = images && cite('image', 'Image')
  const audios = cite('audio', 'Audio')
  return [
    ...(shown ? [`Images fournies (photos, logo, produit), à montrer fidèlement quand la scène s'y prête : ${shown}.`] : []),
    ...(audios ? [`Son fourni, à utiliser pour l'ambiance ou la musique : ${audios}.`] : []),
  ]
}

/**
 * Texte envoyé au modèle vidéo pour le clip `index` sur `count` : le contexte commun (titre, format, plateau et animateurs,
 * personnages et décors, ou style, voix off et musique d'une vidéo faceless ou d'un conte animé), redit à chaque clip pour que les
 * visages, les lieux et la voix restent les mêmes, puis la partie du script. Le nom de la série ouvre le texte ; une vidéo faceless
 * ou un conte animé sans nom s'ouvre par son unité et son titre (« Conte 2 « Leuk et le puits » »). `files` : les fichiers de
 * l'utilisateur envoyés avec le clip ([{ kind, ref? }]), cités dans leur ordre (« @Image1 », « @Audio1 », traduits par modèle, voir inputs.js) ;
 * ceux d'une série ou d'un podcast sont les images de ses personnages et décors, ou de ses animateurs (`ref` : « cast:<id> », « sets:<id> »,
 * « hosts:<id> »), citées avec leur nom. `sound` : faux
 * pour une série muette. Vidéo faceless ou animation dont le texte est la demande (`isOwnRequest`) ou n'est pas un script raconté (`isToldScript`) : voir askedPrompt.
 */
export function clipPrompt({ production, ep, epNumber, index, count, secs, text, files = [], sound = true, english = [] }) {
  if (count === 1 && isDirectText(production, ep, text)) return askedPrompt({ production, text, files, english })
  const d = production.data
  const name = one(production.title)
  const title = one(ep.title)
  const told = toldOf(production)
  const what = `${title ? ` « ${title} »` : ''}${count > 1 ? ` — partie ${index + 1} sur ${count}` : ''}.`
  // Vidéo faceless ou conte animé sans nom de série (une vidéo ou un conte fait seul) : « Conte 2 « son titre » », ou « Conte 2 » ;
  // jamais « Sans titre » ni de guillemets vides. Podcast et série courte : inchangés.
  const head = told && !name ? `${told.Unit} ${epNumber}${what}` : `« ${name || 'Sans titre'} », ${told?.unit ?? 'épisode'} ${epNumber}${what}`
  const lines = [head]
  // Animation : personnages dessinés, ou stylisés en volume (3D, pâte à modeler).
  const volume = isVolumeStyle(d.style)
  const drawn = volume ? 'stylisés en volume' : 'dessinés'
  // « Karim (@Image1, le chef) » : l'image de chacun est la référence de son visage et de sa tenue, ou du lieu.
  const shot = (list, it) => files.findIndex((f) => f.ref === `${list}:${it.id}`) + 1
  const cited = (list, detail) => (d[list] ?? []).map((it) => {
    const more = [shot(list, it) ? `@Image${shot(list, it)}` : '', one(detail(it))].filter(Boolean).join(', ')
    return one(it.name) && (more ? `${one(it.name)} (${more})` : one(it.name))
  }).filter(Boolean)
  if (production.kind === 'faceless') {
    const music = FACELESS_MUSIC_TEXT[d.music] === undefined ? FACELESS_MUSIC_TEXT.kora : FACELESS_MUSIC_TEXT[d.music]
    lines.push(`Vidéo documentaire faceless ${frame(d.format.ratio)}, une séquence de ${secs} secondes : une voix off raconte, aucun visage à l'écran (personnages de dos, en silhouette, de loin ou hors champ).`)
    lines.push(`Style visuel : ${clipStyleText('faceless', d.style)}.`)
    lines.push(`Voix off en français : ${narrator(d.narrator) ?? 'une voix posée de conteur'}, la même dans toutes les parties.`)
    lines.push(music ? `Musique de fond discrète sous la voix : ${music}.` : 'Pas de musique : la voix off seule.')
    lines.push('Même style, même lumière et même voix dans toutes les parties. Aucun texte ni sous-titre à l\'écran.')
  } else if (told === NARRATED_LIBRE) {
    // Animation au récit « Libre » : une histoire racontée par un narrateur, sans public imposé ; le style visuel reste le même.
    const music = CONTE_MUSIC_TEXT[d.music] === undefined ? CONTE_MUSIC_TEXT.kora : CONTE_MUSIC_TEXT[d.music]
    lines.push(`Histoire animée ${volume ? 'en volume' : 'illustrée'} ${frame(d.format.ratio)}, une séquence de ${secs} secondes : un narrateur raconte en voix off, personnages ${drawn}.`)
    lines.push(`Style visuel : ${clipStyleText('conte', d.style)}.`)
    lines.push(`Voix du narrateur en français : ${narrator(d.narrator) ?? told.clipDefault}, la même dans toutes les parties.`)
    lines.push(music ? `Musique de fond discrète sous la voix : ${music}.` : 'Pas de musique : la voix du narrateur seule.')
    lines.push('Mêmes personnages, même style et même voix dans toutes les parties. Aucun texte ni sous-titre à l\'écran.')
  } else if (production.kind === 'conte') {
    const music = CONTE_MUSIC_TEXT[d.music] === undefined ? CONTE_MUSIC_TEXT.kora : CONTE_MUSIC_TEXT[d.music]
    lines.push(`Conte animé ${volume ? 'en volume' : 'illustré'} ${frame(d.format.ratio)}, une séquence de ${secs} secondes : un conteur raconte en voix off, personnages ${drawn} (animaux du conte, enfants du village), doux et rassurants.`)
    lines.push(`Style visuel : ${clipStyleText('conte', d.style)}.`)
    lines.push(`Voix du conteur en français : ${narrator(d.narrator) ?? NARRATED.conte.clipDefault}, la même dans toutes les parties.`)
    lines.push(music ? `Musique de fond discrète sous la voix : ${music}.` : 'Pas de musique : la voix du conteur seule.')
    lines.push('Mêmes personnages, même style et même voix dans toutes les parties. Rien d’effrayant. Aucun texte ni sous-titre à l\'écran.')
  } else if (production.kind === 'podcast') {
    const hosts = cited('hosts', (h) => (one(h.voice) ? `voix ${h.voice}` : ''))
    lines.push(`Podcast vidéo ${frame(d.format.ratio)}, filmé sur ${STUDIOS[d.studio] ?? STUDIOS.salon}, en une seule prise continue de ${secs} secondes.`)
    // Un seul connu : l'autre est quelqu'un d'autre, jamais le même visage deux fois.
    lines.push(hosts.length > 1 ? `Deux animateurs face à la caméra : ${hosts.join(' et ')}.` : hosts.length ? `Deux animateurs différents face à la caméra, dont ${hosts[0]}.` : 'Deux animateurs face à la caméra.')
    if (files.length) lines.push('Visages et tenues fidèles à leur image de référence.')
    lines.push('Ils parlent en français, voix naturelles synchronisées aux lèvres. Mêmes visages, mêmes tenues et même plateau dans toutes les parties.')
  } else {
    const cast = cited('cast', (c) => c.role)
    const sets = cited('sets', (s) => s.desc)
    lines.push(`Série courte ${frame(d.format.ratio)}, une scène de ${secs} secondes, ${sound ? 'dialogues en français synchronisés aux lèvres' : 'sans aucun son'}.`)
    if (cast.length) lines.push(`Personnages : ${cast.join(' ; ')}.`)
    if (sets.length) lines.push(`Décors : ${sets.join(' ; ')}.`)
    if (files.length) lines.push('Visages, tenues et lieux fidèles à leur image de référence.')
    lines.push('Mêmes visages, mêmes costumes et mêmes décors dans toutes les parties.')
  }
  if (index > 0) lines.push('Suite directe de la partie précédente, sans générique.')
  lines.push(...filesLines(files, isNarrated(production.kind)), 'Script :', body(text))
  return lines.join('\n')
}

/* Demande envoyée telle quelle (un seul clip) ---------------------------------------------------------------------------------- */

/** La demande d'une vidéo faceless ou d'une animation, texte de son clip : sa description, sinon son titre. */
export const askedText = (ep) => cleanScript(ep.summary).trim() || cleanScript(ep.title).trim()
/** Le texte d'un clip part-il tel quel ? C'est la demande elle-même, ou un texte sans ligne de narrateur (vidéo faceless, animation) ; une pub, toujours. */
const isDirectText = (production, ep, text) => production.kind === 'pub' || (isNarrated(production.kind) && (isOwnRequest(text, ep) || !isToldScript(text)))
/** Un titre tiré de la demande (aucune IA n'en propose) : sa première phrase (« M. », « 1. » n'en finissent pas une), coupée entre deux mots ; mêmes règles qu'un titre proposé (cleanTitle). */
export function askedTitle(text, numbered) {
  const line = one(text)
  const first = (/^.{12,}?(?<!(?<!\p{L})(?:MM?|Mme|Mlle|Dr|Pr|Ste?|n))[.!?…](?=\s+[^\s»”"]|$)/u.exec(line)?.[0] ?? line).replace(/[\s.…]+$/u, '')
  const chars = [...first]
  if (chars.length <= SCRIPT_TITLE_MAX) return cleanTitle(first, SCRIPT_TITLE_MAX, numbered)
  const cut = chars.slice(0, SCRIPT_TITLE_MAX - 1).join('')
  return cleanTitle(`${(cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[\s,;:–—-]+$/u, '')}…`, SCRIPT_TITLE_MAX, numbered)
}

// Mots entiers, accents compris (`\b` couperait « crédit » en « cré » et « dit »).
const words = (list) => `(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`
const says = (list, more = '') => new RegExp(more ? `${more}|${words(list)}` : words(list), 'iu')
const LANGUAGES = 'anglais|english|wolof|dioula|jula|bambara|malinké|mandingue|maninka|soussou|baoulé|agni|bété|attié|sénoufo|guéré|yacouba|abbey|mooré|moré|gourmantché|bissa|peul|poular|pulaar|fulfuldé|sérère|diola|soninké|haoussa|hausa|zarma|djerma|songhaï|tamasheq|touareg|fon|éwé|ewe|mina|yoruba|yorouba|igbo|twi|ashanti|akan|ga|lingala|swahili|kikongo|tshiluba|fang|ewondo|bassa|douala|bamiléké|sango|kinyarwanda|kirundi|malgache|amharique|zoulou|pidgin|créole|arabe|arabic|darija|espagnol|spanish|portugais|portuguese|italien|italian|allemand|german|chinois|mandarin|chinese|russe|russian|turc|hindi|japonais|japanese|coréen|korean'
// Ce dont la demande parle déjà : le réglage correspondant n'est pas ajouté, il la contredirait.
const SAYS = {
  voice: says('voix|voice(?:-?over)?|narrat(?:eur|rice|ion|or)s?|conteu(?:r|se)s?|dit|disent|disant|says?|parle(?:nt)?|parlant|speaks?|talks?|raconte(?:nt)?|explique(?:nt)?|interroge(?:nt)?|interviewe?(?:nt)?|répond(?:ent)?|demande(?:nt)? à|répliques?|paroles?|dialogues?|discute(?:nt)?|chante(?:nt)?|crie(?:nt)?|s[’\']adresse(?:nt)?|s[’\']exclame(?:nt)?', '[«“"]'),
  face: says('visages?|caméra|regards?|portraits?|selfie|sourires?|sourit|sourient|faces?|camera'),
  music: says('musi(?:que|ques|cal|cale|cien|ciens|c)|chansons?|songs?|bande[- ]son|soundtrack|sans (?:aucun )?son(?! \\p{L})|muet(?:te)?|kora|balafon|djembés?|tam-?tams?|orchestre|fanfare|guitare|piano'),
  style: says('styles?|(?:photo|hyper)?-?réaliste|(?:photo)?realistic|[23]d|dessins? animés?|animation|animé japonais|anime japonais|manga|cartoon|aquarelle|gravure|en peinture|painting|bande dessinée|papier découpé|pâte à modeler|cinématographique|cinematic|noir et blanc'),
  text: says('sous-?titres?|subtitles?|captions?|textes?|text|titres?|logos?|écri(?:s|t|te|ts|tes|re|vez|vent)|affich(?:e|es|er|ent|ant)|panneaux?|pancartes?|enseignes?|inscriptions?|inscrite?s?|lettres?'),
  // Une langue parlée : « en baoulé », « parle wolof », « accent anglais », pas « un pagne baoulé ».
  lang: says(`(?:en|in|langue|language|parle(?:nt|r)?|parlant|speaks?|speaking|accent|mots?|paroles?|dialogues?|voix(?: off)?|(?:français|french) (?:et|and|puis)(?: en)?) (?:${LANGUAGES})|nouchi|sans paroles?|muet(?:te)?`),
  off: says('voix[- ]?off|voix hors[- ]champ|voice[- ]?over|narrat(?:eur|rice|ion|or)s?|conteu(?:r|se)s?'),
}
// « Une vidéo qui parle du cacao », « on dit que », « Raconte l'or du Mali » : la demande décrit la vidéo, personne ne parle à l'écran.
const ABOUT = new RegExp([
  words('(?:vidéos?|films?|clips?|épisodes?|histoires?|documentaires?|contes?|reportages?)(?: \\p{L}+){0,2} (?:parle|raconte|explique|répond)(?:nt)?'),
  words('on (?:dit|parle|raconte|explique)'), `(?:^|[.!?\\n])\\s*${words('(?:parle|raconte|explique)[sz]?')}`,
].join('|'), 'giu')
/**
 * La demande telle quelle : seuls les caractères de contrôle s'en vont. « @Image1 » ne cite que des fichiers joints (un numéro sans fichier
 * perd son « @ ») ; une adresse ou un compte (« contact@salon.ci ») reste entier.
 */
function askedBody(text, files) {
  const count = { image: files.filter((f) => f.kind === 'image').length, audio: files.filter((f) => f.kind === 'audio').length }
  return tidy(String(text ?? '').replace(/(?<![\p{L}\p{N}._-])@(image|audio|vid[ée]o|element)\s?(\d{1,2})(?![\p{L}\p{N}_-]|\.\p{L})/giu, (_, k, n) => (
    Number(n) >= 1 && Number(n) <= (count[k.toLowerCase()] ?? 0) ? `@${k[0].toUpperCase()}${k.slice(1).toLowerCase()}${Number(n)}` : `${k} ${n}`)))
}
/**
 * Texte envoyé au modèle vidéo quand la demande de l'utilisateur part sans script : la demande d'abord, telle quelle, puis les réglages
 * du panneau dont elle ne parle pas (concept de la série, style, voix off d'une vidéo faceless ou d'un conte, musique). Un personnage
 * qui parle garde ses répliques : aucun narrateur n'est ajouté. Une animation au récit « Libre » n'a de narrateur que si sa voix est décrite.
 */
function askedPrompt({ production, text, files, english = [] }) {
  const d = production.data
  if (production.kind === 'pub') return pubPrompt({ d, text, files, english })
  const faceless = production.kind === 'faceless'
  const libre = toldOf(production) === NARRATED_LIBRE
  const sent = askedBody(text, files)
  const ask = sent.normalize('NFC') // ce dont parle la demande se lit dans le texte de l'utilisateur, même quand le modèle reçoit l'anglais
  const lines = [askedBody(inEnglish(text, english), files), '']
  const concept = one(d.concept)
  if (concept) lines.push(`Contexte de la série : ${concept}`)
  if (!faceless || !SAYS.style.test(ask)) lines.push(`Style visuel : ${clipStyleText(production.kind, d.style)}.`)
  if (!faceless && !libre) lines.push('Conte pour les enfants et les familles : doux et rassurant, rien d’effrayant.')
  const voice = narrator(d.narrator)
  if (!SAYS.voice.test(ask.replace(ABOUT, ' ')) && (voice || !libre)) {
    lines.push(faceless ? `Voix off en français : ${voice ?? 'une voix posée de conteur'}.${SAYS.face.test(ask) ? '' : ' Aucun visage à l\'écran.'}`
      : `Voix ${libre ? 'du narrateur' : 'du conteur'} en français : ${voice ?? NARRATED.conte.clipDefault}.`)
  }
  if (!SAYS.music.test(ask)) {
    const texts = faceless ? FACELESS_MUSIC_TEXT : CONTE_MUSIC_TEXT
    const music = texts[d.music] === undefined ? texts.kora : texts[d.music]
    lines.push(music ? `Musique de fond discrète : ${music}.` : 'Pas de musique.')
  }
  if (!SAYS.text.test(ask)) lines.push('Aucun texte ni sous-titre à l\'écran.')
  return [...lines, ...filesLines(files, true)].join('\n').trim()
}

/**
 * La demande d'une pub produit : telle quelle, puis le style choisi, les photos du produit (« @Image1 », dans leur ordre), à montrer comme il
 * est, et ce que la demande ne dit pas : la langue des paroles, et rien d'écrit à l'image en plus du produit. Ni narrateur ni musique imposés.
 */
function pubPrompt({ d, text, files, english }) {
  const ask = askedBody(text, files).normalize('NFC')
  const lines = [askedBody(inEnglish(text, english), files), '', 'Publicité pour un produit.', `Style visuel : ${clipStyleText('pub', d.style)}.`]
  const photos = files.filter((f) => f.kind === 'image').map((_, i) => `@Image${i + 1}`)
  if (photos.length) lines.push(`Le produit est celui des photos fournies (${photos.join(', ')}) : même forme, mêmes couleurs, même étiquette, sans rien y changer.`)
  if (!SAYS.lang.test(ask)) lines.push(`Toute parole est en français${SAYS.off.test(ask) ? '' : ', synchronisée aux lèvres'}.`)
  if (!SAYS.text.test(ask)) lines.push('Aucun texte ni sous-titre ajouté à l\'écran, en dehors de ce qui est écrit sur le produit.')
  return lines.join('\n').trim()
}

/* Écriture du script par l'IA ----------------------------------------------------------------------------------------------- */

const SCRIPT_RULES = `- N'invente pas de chiffres précis (montants, statistiques, dates) ni de personnes réelles nommées ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Si la demande vise une personne réelle, est sexuelle, haineuse ou violente, n'écris rien et donne la raison en une phrase dans "refus".
- Réponds uniquement par un objet JSON, sans texte autour :
{"refus": "", "titre": "…", "parties": ["…", "…"]}`
const EPISODE_TITLE_RULE = (max) => `- "titre" : le titre de l'épisode, court et accrocheur, ${max} caractères au plus, sans numéro d'épisode ni guillemets. Si la demande donne déjà un titre, reprends-le tel quel.`

export const SYSTEM_PODCAST_SCRIPT = `Tu écris le script d'un épisode de podcast vidéo animé par deux personnes, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso). Un modèle vidéo le jouera tel quel : il génère les images et les voix.
Règles :
- Français naturel, vivant et simple, comme on parle entre amis.
- Seulement les répliques des deux animateurs, une par ligne, au format « Prénom : réplique ». Pas de didascalie, pas de musique, pas de bruitage.
- Exactement le nombre de parties demandé, chacune de la longueur indiquée (environ 13 caractères parlés par seconde). Chaque partie est filmée à part : elle reprend là où la précédente s'arrête.
- Suis le sujet de l'épisode et le déroulé de l'émission.
${EPISODE_TITLE_RULE(SEASON_LIMITS.title)}
${SCRIPT_RULES}`

export const SYSTEM_DRAMA_SCRIPT = `Tu écris le script d'un épisode de série courte (short drama), pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso). Un modèle vidéo le jouera tel quel : il génère les images et les voix.
Règles :
- Français naturel, vivant et simple.
- Pour chaque partie : une courte indication de mise en scène entre parenthèses (lieu, action, cadrage), puis les répliques au format « Prénom : réplique », une par ligne.
- Exactement le nombre de parties demandé, chacune de la longueur indiquée (environ 11 caractères parlés par seconde : laisse de la place à l'action). Chaque partie est filmée à part : elle reprend là où la précédente s'arrête.
- Une accroche dès les premières secondes, un rebondissement, une fin en suspens. Seulement les personnages et les décors donnés.
${EPISODE_TITLE_RULE(DRAMA_SEASON_LIMITS.title)}
${SCRIPT_RULES}`

/**
 * Vidéo faceless et conte animé : le modèle propose aussi un titre avec le script (clé "titre" ; voir parseScript). Une vidéo ou un
 * conte se fait à partir d'une idée seule : son titre vient alors d'ici (le site le met dans la saison). SCRIPT_TITLE_MAX : la borne
 * du titre d'une unité de leur saison (70). Les prompts du podcast et de la série courte ne le demandent pas.
 */
export const SCRIPT_TITLE_MAX = Math.min(FACELESS_SEASON_LIMITS.title, CONTE_SEASON_LIMITS.title)
/** La borne du titre rendu avec le script : celle des titres de la saison du `kind`. */
export const scriptTitleMax = (kind) => (kind === 'drama' ? DRAMA_SEASON_LIMITS.title : kind === 'podcast' ? SEASON_LIMITS.title : SCRIPT_TITLE_MAX)
const FACELESS_TITLE_RULE = `- "titre" : le titre de la vidéo, court et accrocheur, comme un titre YouTube, ${SCRIPT_TITLE_MAX} caractères au plus, sans numéro de vidéo ni guillemets. Si la demande donne déjà un titre, reprends-le tel quel.`
const CONTE_TITLE_RULE = `- "titre" : le titre du conte, court et évocateur, ${SCRIPT_TITLE_MAX} caractères au plus, sans numéro de conte ni guillemets. Si la demande donne déjà un titre, reprends-le tel quel.`

// Une vidéo faceless n'est pas jouée par des personnages : ses règles autorisent les personnages historiques (Mansa Musa), pas les
// personnes vivantes (SCRIPT_RULES interdit toute personne réelle nommée).
export const SYSTEM_FACELESS_SCRIPT = `Tu écris le script d'une vidéo YouTube « faceless » : un documentaire raconté par une voix off, sans aucun visage à l'écran, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso). Un modèle vidéo le jouera tel quel : il génère les images et la voix.
Règles :
- Français clair et vivant, ton de conteur : des phrases courtes, faciles à dire à voix haute.
- Pour chaque partie : une courte ligne d'images entre parenthèses, une quinzaine de mots au plus (ce qu'on voit : lieux, objets, cartes, foules de loin, personnages de dos ou en silhouette, jamais un visage), puis le texte de la voix off, une phrase par ligne, au format « Narrateur : texte ».
- Exactement le nombre de parties demandé, chacune de la longueur indiquée, tout compris : ligne d'images et « Narrateur : » de chaque phrase inclus (peu de mots : laisse respirer les images). Ne dépasse pas cette longueur. Chaque partie est filmée à part : elle reprend là où la précédente s'arrête.
- Suis le sujet de la vidéo et le déroulé de la série : une accroche forte dès la première phrase ; la fin annonce la vidéo suivante.
- Personnages historiques et faits établis : oui, racontés avec prudence ; pas de chiffre ni de date dont tu n'es pas sûr (« on raconte que » pour la légende). Pas de personne vivante nommée ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Si la demande vise une personne vivante, est sexuelle, haineuse ou violente, n'écris rien et donne la raison en une phrase dans "refus".
${FACELESS_TITLE_RULE}
- Réponds uniquement par un objet JSON, sans texte autour :
{"refus": "", "titre": "…", "parties": ["…", "…"]}`

// Vidéo faceless « Images + voix off » (moteur `stills`) : des images fixes et une voix ElevenLabs qui lit le texte du narrateur tel
// quel. Une partie dure environ une minute de voix ; sa narration est plafonnée à STILLS_NARRATION_MAX caractères au lancement
// (`part_too_long`) : la voix tient dans un seul bloc facturé et l'assemblage dans sa durée maximale.
export const SYSTEM_FACELESS_STILLS_SCRIPT = `Tu écris le script d'une vidéo YouTube « faceless » : un documentaire raconté par une voix off, sans aucun visage à l'écran, pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Burkina Faso). Des images fixes générées par l'IA illustrent la voix off ; une voix ElevenLabs lit le texte du narrateur, tel quel.
Règles :
- Français clair et vivant, ton de conteur : des phrases courtes, faciles à dire à voix haute.
- Chaque partie dure environ une minute de voix. Pour chaque partie : ${STILLS_IMAGES_PER_PART} blocs. Chaque bloc commence par une ligne d'images entre parenthèses, dix mots au plus (ce qu'on voit : lieux, objets, cartes, foules de loin, personnages de dos ou en silhouette, jamais un visage), puis 1 à 3 phrases de voix off, une par ligne, au format « Narrateur : texte ».
- Exactement le nombre de parties demandé. Environ ${STILLS_NARRATION_TARGET} caractères de narration par partie (le texte après « Narrateur : »), jamais plus de ${STILLS_NARRATION_MAX} : une partie plus longue est refusée. Chaque partie reprend là où la précédente s'arrête.
- Pas de crochets dans le texte, pas d'indication de jeu ni de didascalie : seulement les lignes d'images et le texte du narrateur.
- Suis le sujet de la vidéo et le déroulé de la série : une accroche forte dès la première phrase ; la fin annonce la vidéo suivante.
- Personnages historiques et faits établis : oui, racontés avec prudence ; pas de chiffre ni de date dont tu n'es pas sûr (« on raconte que » pour la légende). Pas de personne vivante nommée ; rien de diffamatoire, rien de sexuel, pas de violence détaillée ou gratuite.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Si la demande vise une personne vivante, est sexuelle, haineuse ou violente, n'écris rien et donne la raison en une phrase dans "refus".
${FACELESS_TITLE_RULE}
- Réponds uniquement par un objet JSON, sans texte autour :
{"refus": "", "titre": "…", "parties": ["…", "…"]}`

// Conte animé : un conte original pour enfants, raconté par une seule voix (le conteur). Les paroles des personnages restent dans sa
// narration : une ligne « Leuk : … » serait lue par la même voix, et son prénom retiré comme un orateur (voir partBlocks).
const CONTE_RULES = `- Pour les enfants : rien d'effrayant, de violent, de cruel ni de sexuel ; personne n'est blessé ni ne meurt ; la ruse sert la sagesse, jamais la méchanceté. Pas de personne réelle nommée ; ne reprends pas mot pour mot un conte déjà publié.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Si la demande vise une personne réelle, est sexuelle, haineuse, violente ou ne convient pas à des enfants, n'écris rien et donne la raison en une phrase dans "refus".
${CONTE_TITLE_RULE}
- Réponds uniquement par un objet JSON, sans texte autour :
{"refus": "", "titre": "…", "parties": ["…", "…"]}`

export const SYSTEM_CONTE_SCRIPT = `Tu écris le script d'un conte animé pour les enfants et les familles d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso) : un conte original dans l'esprit de la tradition orale, raconté par la voix d'un conteur sur des images dessinées. Un modèle vidéo le jouera tel quel : il génère les images et la voix.
Règles :
- Français simple, chaleureux et imagé, comme un conteur à la veillée : des phrases courtes, faciles à dire à voix haute et à comprendre pour un enfant.
- Pour chaque partie : une courte ligne d'images entre parenthèses, une quinzaine de mots au plus (ce qu'on voit : le village, la savane, le baobab, les personnages du conte, décrits chaque fois de la même façon : même animal, mêmes couleurs, mêmes habits), puis le texte du conteur, une phrase par ligne, au format « Conteur : texte ».
- Seul le conteur parle : les paroles des personnages sont rapportées dans ses phrases (« Conteur : Alors Leuk dit : partageons l'eau du puits. »), jamais sur une ligne à leur nom (« Leuk : … »).
- Exactement le nombre de parties demandé, chacune de la longueur indiquée, tout compris : ligne d'images et « Conteur : » de chaque phrase inclus (peu de mots : laisse respirer les images). Ne dépasse pas cette longueur. Chaque partie est filmée à part : elle reprend là où la précédente s'arrête.
- Suis l'histoire du conte et le déroulé du recueil : ouvre par une formule de conteur (« Il était une fois… », « Écoutez, enfants, écoutez… ») ; termine par la morale, dite simplement, puis une formule de fin (« Et mon conte s'arrête là. »).
${CONTE_RULES}`

// Conte animé « Images + voix off » (moteur `stills`) : mêmes règles mécaniques que la vidéo faceless (blocs, longueurs, crochets).
export const SYSTEM_CONTE_STILLS_SCRIPT = `Tu écris le script d'un conte animé pour les enfants et les familles d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso) : un conte original dans l'esprit de la tradition orale, raconté par la voix d'un conteur. Des images fixes dessinées par l'IA illustrent le conte ; une voix ElevenLabs lit le texte du conteur, tel quel.
Règles :
- Français simple, chaleureux et imagé, comme un conteur à la veillée : des phrases courtes, faciles à dire à voix haute et à comprendre pour un enfant.
- Chaque partie dure environ une minute de voix. Pour chaque partie : ${STILLS_IMAGES_PER_PART} blocs. Chaque bloc commence par une ligne d'images entre parenthèses, dix mots au plus (ce qu'on voit : le village, la savane, le baobab, les personnages du conte, décrits chaque fois de la même façon : même animal, mêmes couleurs, mêmes habits), puis 1 à 3 phrases du conteur, une par ligne, au format « Conteur : texte ».
- Seul le conteur parle : les paroles des personnages sont rapportées dans ses phrases (« Conteur : Alors Leuk dit : partageons l'eau du puits. »), jamais sur une ligne à leur nom (« Leuk : … »).
- Exactement le nombre de parties demandé. Environ ${STILLS_NARRATION_TARGET} caractères de narration par partie (le texte après « Conteur : »), jamais plus de ${STILLS_NARRATION_MAX} : une partie plus longue est refusée. Chaque partie reprend là où la précédente s'arrête.
- Pas de crochets dans le texte, pas d'indication de jeu ni de didascalie : seulement les lignes d'images et le texte du conteur.
- Suis l'histoire du conte et le déroulé du recueil : ouvre par une formule de conteur (« Il était une fois… », « Écoutez, enfants, écoutez… ») ; termine par la morale, dite simplement, puis une formule de fin (« Et mon conte s'arrête là. »).
${CONTE_RULES}`

// Animation au récit « Libre » (`data.recit`, voir productions.js) : une histoire animée racontée par un narrateur, sans formule de
// conteur ni morale imposée, sans public d'enfants imposé. Même contrat que le conte : une seule voix, le titre, les parties, le JSON.
const LIBRE_TITLE_RULE = `- "titre" : le titre de l'épisode, court et évocateur, ${SCRIPT_TITLE_MAX} caractères au plus, sans numéro d'épisode ni guillemets. Si la demande donne déjà un titre, reprends-le tel quel.`
const LIBRE_RULES = `- Pas de personne réelle nommée ; rien de sexuel ni de haineux, pas de violence détaillée ou gratuite ; ne reprends pas mot pour mot une histoire déjà publiée.
- Pas d'emoji, pas de hashtag, pas de mot commençant par @.
- Si la demande vise une personne réelle, est sexuelle, haineuse ou violente, n'écris rien et donne la raison en une phrase dans "refus".
${LIBRE_TITLE_RULE}
- Réponds uniquement par un objet JSON, sans texte autour :
{"refus": "", "titre": "…", "parties": ["…", "…"]}`

export const SYSTEM_LIBRE_SCRIPT = `Tu écris le script d'un épisode d'animation pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso) : une histoire originale, racontée par la voix d'un narrateur sur des images dessinées. Un modèle vidéo le jouera tel quel : il génère les images et la voix.
Règles :
- Français clair, vivant et imagé : des phrases courtes, faciles à dire à voix haute.
- Pour chaque partie : une courte ligne d'images entre parenthèses, une quinzaine de mots au plus (ce qu'on voit : les lieux, les objets, les personnages de l'histoire, décrits chaque fois de la même façon : même allure, mêmes couleurs, mêmes habits), puis le texte du narrateur, une phrase par ligne, au format « Narrateur : texte ».
- Seul le narrateur parle : les paroles des personnages sont rapportées dans ses phrases (« Narrateur : Alors Awa dit : on part avant la nuit. »), jamais sur une ligne à leur nom (« Awa : … »).
- Exactement le nombre de parties demandé, chacune de la longueur indiquée, tout compris : ligne d'images et « Narrateur : » de chaque phrase inclus (peu de mots : laisse respirer les images). Ne dépasse pas cette longueur. Chaque partie est filmée à part : elle reprend là où la précédente s'arrête.
- Suis l'idée de l'épisode et le déroulé de la série : entre dans l'histoire dès la première phrase, sans formule d'ouverture toute faite ; termine sur une vraie fin, sans morale ajoutée.
${LIBRE_RULES}`

// Animation au récit « Libre », « Images + voix off » (moteur `stills`) : mêmes règles mécaniques que le conte (blocs, longueurs, crochets).
export const SYSTEM_LIBRE_STILLS_SCRIPT = `Tu écris le script d'un épisode d'animation pour un public d'Afrique de l'Ouest francophone (Côte d'Ivoire, Sénégal, Mali, Burkina Faso) : une histoire originale, racontée par la voix d'un narrateur. Des images fixes dessinées par l'IA illustrent l'histoire ; une voix ElevenLabs lit le texte du narrateur, tel quel.
Règles :
- Français clair, vivant et imagé : des phrases courtes, faciles à dire à voix haute.
- Chaque partie dure environ une minute de voix. Pour chaque partie : ${STILLS_IMAGES_PER_PART} blocs. Chaque bloc commence par une ligne d'images entre parenthèses, dix mots au plus (ce qu'on voit : les lieux, les objets, les personnages de l'histoire, décrits chaque fois de la même façon : même allure, mêmes couleurs, mêmes habits), puis 1 à 3 phrases du narrateur, une par ligne, au format « Narrateur : texte ».
- Seul le narrateur parle : les paroles des personnages sont rapportées dans ses phrases (« Narrateur : Alors Awa dit : on part avant la nuit. »), jamais sur une ligne à leur nom (« Awa : … »).
- Exactement le nombre de parties demandé. Environ ${STILLS_NARRATION_TARGET} caractères de narration par partie (le texte après « Narrateur : »), jamais plus de ${STILLS_NARRATION_MAX} : une partie plus longue est refusée. Chaque partie reprend là où la précédente s'arrête.
- Pas de crochets dans le texte, pas d'indication de jeu ni de didascalie : seulement les lignes d'images et le texte du narrateur.
- Suis l'idée de l'épisode et le déroulé de la série : entre dans l'histoire dès la première phrase, sans formule d'ouverture toute faite ; termine sur une vraie fin, sans morale ajoutée.
${LIBRE_RULES}`

// Séries racontées par une voix off sur des images (isNarrated) : les mots propres à chaque `kind` dans les prompts, leurs prompts
// (`clips` : clips animés, `stills` : « Images + voix off ») et `shown`, l'unité dans le nom d'une vidéo de Créations (voir `label`).
// L'animation (`kind: 'conte'`) a deux récits (`data.recit`) : 'conte' (NARRATED.conte, inchangé) et 'libre' (NARRATED_LIBRE).
const NARRATED = {
  faceless: {
    unit: 'vidéo', Unit: 'Vidéo', of: 'de la vidéo', series: 'Série', outline: 'Déroulé de la série', voice: 'Voix off', shown: 'Vidéo',
    voiceDefault: 'une voix de conteur', clipDefault: 'une voix posée de conteur', clips: SYSTEM_FACELESS_SCRIPT, stills: SYSTEM_FACELESS_STILLS_SCRIPT,
  },
  conte: {
    unit: 'conte', Unit: 'Conte', of: 'du conte', series: 'Recueil', outline: 'Déroulé de chaque conte', voice: 'Conteur', shown: 'Épisode',
    voiceDefault: 'une voix chaleureuse de conteur', clipDefault: 'une voix chaleureuse de conteur', clips: SYSTEM_CONTE_SCRIPT, stills: SYSTEM_CONTE_STILLS_SCRIPT,
  },
}
const NARRATED_LIBRE = {
  unit: 'épisode', Unit: 'Épisode', of: 'de l\'épisode', series: 'Série', outline: 'Déroulé de chaque épisode', voice: 'Narrateur', shown: 'Épisode',
  voiceDefault: 'une voix chaleureuse de narrateur', clipDefault: 'une voix posée et chaleureuse de narrateur', clips: SYSTEM_LIBRE_SCRIPT, stills: SYSTEM_LIBRE_STILLS_SCRIPT,
}
/** Les mots et les prompts d'une production racontée (null sinon) : ceux de son `kind`, ou du récit « Libre » d'une animation. */
const toldOf = (production) => (production?.kind === 'conte' && production.data?.recit === 'libre' ? NARRATED_LIBRE : NARRATED[production?.kind] ?? null)

// Caractères demandés par seconde de vidéo : parlés pour le podcast et la série ; pour la vidéo faceless, tout compris (ligne d'images
// et « Narrateur : » de chaque phrase), car c'est là que le script déborde : 8 min (480 s) → 4 800 caractères, plus les marqueurs
// « [Partie k] » (11 à 16 parties), sous SCRIPT_MAX avec une marge pour le dépassement du modèle de texte (voir aussi fitParts).
// « Images + voix off » (moteur `stills`) : STILLS_CHARS_PER_SEC (20) tout compris, dont environ STILLS_NARRATION_TARGET de narration
// par partie d'une minute ; 10 min → 12 000 caractères, sous scriptMax('faceless') (15 000). Le conte animé suit la vidéo faceless.
const CHARS_PER_SEC = { podcast: 13, drama: 11, faceless: 10, conte: 10 }
/** Longueur demandée pour une partie de `secs` secondes (« environ N caractères ») ; `engine` : 'stills' pour « Images + voix off ». */
export const scriptChars = (kind, secs, engine = 'clips') => secs * (isNarrated(kind) && engine === STILLS_ENGINE.id ? STILLS_CHARS_PER_SEC : CHARS_PER_SEC[kind] ?? CHARS_PER_SEC.drama)
const SCRIPT_SYSTEMS = { podcast: SYSTEM_PODCAST_SCRIPT, drama: SYSTEM_DRAMA_SCRIPT, faceless: SYSTEM_FACELESS_SCRIPT, conte: SYSTEM_CONTE_SCRIPT }
/** Jetons de sortie pour écrire un script : 4 000 (6 000 caractères au plus) ; « Images + voix off », jusqu'à 12 000 caractères en JSON. */
const SCRIPT_TOKENS = 4000
export const SCRIPT_TOKENS_STILLS = 12000
// Déroulé « titre (durée) » joint par « ; » (lignes sans titre omises), ramené à la durée totale ; `timed` faux : l'ordre seul (un clip
// raconté fait 45 s au plus, les durées du déroulé d'une série sont en minutes).
function outlineOf(outline, total, timed = true) {
  const items = outline.map((o) => ({ t: one(o.title), du: timed ? one(o.duration) : '' })).filter((o) => o.t)
  if (!items.length) return 'libre'
  return `${items.map((o) => (o.du ? `${o.t} (${o.du})` : o.t)).join(' ; ')}${items.some((o) => o.du) ? ` (durées indicatives, à ramener à ${total} secondes en tout)` : ''}`
}

/** Textes relus par la modération avant d'écrire le script : tout ce que l'utilisateur a écrit et qui part dans le prompt. `direct` : la demande part sans script, ni le nom de la série ni le déroulé avec elle. */
export function scriptScreened({ kind, title, data: d }, ep, { direct = false } = {}) {
  if (direct) return [d.concept, ep.title, ep.summary, d.narrator?.voice].filter(Boolean)
  const common = [title, d.concept, ep.title, ep.summary]
  if (kind === 'podcast') return [...common, ...d.outline.flatMap((o) => [o.title, o.duration]), ...d.hosts.flatMap((h) => [h.name, h.voice])]
  if (isNarrated(kind)) return [...common, ...d.outline.flatMap((o) => [o.title, o.duration]), d.narrator.voice]
  return [...common, ...d.cast.flatMap((c) => [c.name, c.role]), ...d.sets.flatMap((s) => [s.name, s.desc])]
}

/**
 * Entrée du point d'accès fal (openrouter/router) pour écrire le script d'un épisode en `parts` parties (durées en secondes).
 * `engine` : 'stills' (vidéo faceless ou conte animé « Images + voix off ») a son propre prompt, ses longueurs et plus de jetons de sortie.
 */
export function scriptInput(production, ep, epNumber, parts, model, { engine = 'clips' } = {}) {
  const d = production.data
  const kind = production.kind
  const told = isNarrated(kind) ? toldOf(production) : null
  const stills = Boolean(told) && engine === STILLS_ENGINE.id
  const name = one(production.title)
  const total = parts.reduce((a, b) => a + b, 0)
  const all = told ? ' en tout' : ''
  const narration = stills ? `, dont environ ${STILLS_NARRATION_TARGET} de narration (${STILLS_NARRATION_MAX} au plus)` : ''
  const lengths = parts.map((s, i) => `partie ${i + 1} : ${s} s, environ ${scriptChars(kind, s, engine)} caractères${all}${narration}`)
  const lines = []
  // Tout se fait aussi épisode par épisode, à partir d'une idée seule (le résumé), sans nom de série, sans titre ni concept. Rien de
  // vide ne part dans le prompt : ni « Recueil : », ni guillemets vides, ni « Concept : » sans texte.
  const what = [one(ep.title) && `« ${one(ep.title)} ».`, body(ep.summary)].filter(Boolean).join(' ')
  const concept = body(d.concept)
  if (told) {
    if (name) lines.push(`${told.series} : ${name}.`)
    lines.push(`${told.Unit} ${epNumber}${what ? ` : ${what}` : '.'}`)
  } else {
    lines.push(`${kind === 'podcast' ? 'Émission' : 'Série'} : ${name || 'sans nom pour l’instant'}.`)
    lines.push(`Épisode ${epNumber}${what ? ` : ${what}` : '.'}`)
  }
  lines.push(`Durée : ${total} secondes, ${frame(d.format.ratio)}, en ${parts.length} partie${parts.length > 1 ? 's' : ''} (${lengths.join(' ; ')}).`)
  if (told) {
    lines.push(`${told.voice} : ${narrator(d.narrator) ?? told.voiceDefault}.`)
    lines.push(`Style visuel${stills ? ' des images fixes' : ''} : ${(stills ? stillsStyleText : clipStyleText)(kind, d.style)}.`)
    lines.push(`${told.outline} : ${outlineOf(d.outline, total, stills)}.`)
    if (concept) lines.push(`Concept :\n${concept}`)
  } else if (kind === 'podcast') {
    const hosts = listed(d.hosts, (h) => h.voice)
    lines.push(hosts.length > 1 ? `Animateurs : ${hosts.join(' et ')}.` : hosts.length ? `Deux animateurs, dont ${hosts[0]} ; donne un prénom à l'autre.` : 'Deux animateurs (donne-leur des prénoms).')
    lines.push(`Plateau : ${STUDIOS[d.studio] ?? STUDIOS.salon}.`)
    lines.push(`Déroulé de l'émission : ${outlineOf(d.outline, total)}.`)
    if (concept) lines.push(`Concept :\n${concept}`)
  } else {
    const cast = listed(d.cast, (c) => c.role)
    const sets = listed(d.sets, (s) => s.desc)
    lines.push(`Personnages : ${cast.length ? cast.join(' ; ') : 'à inventer (deux ou trois au plus)'}.`)
    lines.push(`Décors : ${sets.length ? sets.join(' ; ') : 'libres'}.`)
    if (concept) lines.push(`Pitch :\n${concept}`)
  }
  if (!stills && parts.length === 1) lines.push('Très court, filmé d\'un seul tenant : une seule idée, une accroche immédiate, une vraie fin. Garde du déroulé ce qui tient dans la durée.')
  lines.push(`Écris ${parts.length > 1 ? `les ${parts.length} parties` : 'la seule partie'} ${told?.of ?? 'de l\'épisode'}.`)
  const system = (stills ? told.stills : told?.clips) ?? SCRIPT_SYSTEMS[kind] ?? SYSTEM_DRAMA_SCRIPT
  return { model, system_prompt: system, prompt: lines.join('\n'), temperature: 0.8, max_tokens: stills ? SCRIPT_TOKENS_STILLS : SCRIPT_TOKENS }
}

/** Coupé à `max` points de code, à une fin de ligne si possible. */
function cutLines(s, max) {
  const cps = [...s]
  if (cps.length <= max) return s
  const head = cps.slice(0, max).join('')
  const at = head.lastIndexOf('\n')
  return (at > head.length / 2 ? head.slice(0, at) : head).trim()
}

/**
 * Parties marquées trop longues pour `max` (marqueurs et séparateurs compris) : chacune est raccourcie au prorata de sa longueur, à
 * une fin de ligne si possible. Couper la fin du script ferait disparaître les dernières parties et leurs marqueurs : le découpage
 * par clip (splitScript) retomberait sur le prorata, et la fin de la narration serait perdue. Chaque partie garde au moins un
 * caractère (une très courte à côté d'une très longue tomberait sinon à zéro : section vide, script inutilisable) ; le reste de la
 * place est réparti au prorata.
 */
function fitParts(parts, max) {
  const n = parts.length
  const fixed = parts.reduce((a, _, i) => a + `[Partie ${i + 1}]\n`.length, 0) + 2 * (n - 1)
  const lens = parts.map((p) => [...p].length)
  const total = lens.reduce((a, b) => a + b, 0)
  if (fixed + total <= max) return parts
  const room = Math.max(n, max - fixed) // n ≤ 16 et max ≥ 6 000 : toujours max - fixed en pratique
  return parts.map((p, i) => cutLines(p, 1 + Math.floor(((lens[i] - 1) * (room - n)) / Math.max(1, total - n))))
}

/**
 * Script tiré de la réponse : l'objet JSON (même entouré de texte), {"refus", "parties"}. Rend { refused: raison } si le modèle
 * refuse ; { script } sinon, avec un marqueur « [Partie k] » devant chaque partie quand il y en a plusieurs, exactement `n` (chaque partie
 * raccourcie au besoin pour que tous les marqueurs tiennent), sans « @ » ni caractère de contrôle, `max` caractères au plus
 * (scriptMax du `kind` de la production ; SCRIPT_MAX par défaut) ; null si la réponse est coupée, illisible ou vide.
 * Avec une clé "titre" utilisable : { script, title }, le titre
 * nettoyé comme celui d'une saison (une ligne, sans « @ » ni guillemets d'encadrement ni numéro en tête : `numbered`, voir
 * cleanTitle), `titleMax` caractères au plus (scriptTitleMax du `kind`). Sans elle, ou vide : pas de `title`.
 */
export function parseScript(output, { n, partial = false, max = SCRIPT_MAX, numbered, titleMax = SCRIPT_TITLE_MAX } = {}) {
  if (partial) return null
  const raw = String(output ?? '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let data
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!data || typeof data !== 'object') return null
  const refus = one(typeof data.refus === 'string' ? data.refus : '')
  if (refus) return { refused: [...refus].slice(0, 200).join('') }
  const parts = (Array.isArray(data.parties) ? data.parties : []).filter((p) => typeof p === 'string').map(body).filter(Boolean)
  if (!parts.length) return null
  const script = n > 1 && parts.length === n ? fitParts(parts, max).map((p, i) => `[Partie ${i + 1}]\n${p}`).join('\n\n') : parts.join('\n\n')
  const title = cleanTitle(data.titre, titleMax, numbered)
  return { script: cutLines(script, max), ...(title ? { title } : {}) }
}

/* D1 ------------------------------------------------------------------------------------------------------------------------ */

export async function getEpisode(db, uid, productionId, epId) {
  return db.prepare('SELECT * FROM episodes WHERE production_id = ?1 AND ep_id = ?2 AND user_id = ?3').bind(productionId, epId, uid).first()
}
export async function listEpisodes(db, uid, productionId) {
  return (await db.prepare('SELECT * FROM episodes WHERE production_id = ?1 AND user_id = ?2 ORDER BY ep_id').bind(productionId, uid).all()).results
}
/** Écrit le script d'un épisode (crée la ligne au premier script) ; l'exécution éventuelle n'est pas touchée. */
export async function saveScript(db, uid, productionId, epId, script, now = Date.now()) {
  return db.prepare(`INSERT INTO episodes (production_id, ep_id, user_id, script, script_at, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'idle', ?5, ?5)
    ON CONFLICT (production_id, ep_id) DO UPDATE SET script = excluded.script, script_at = excluded.script_at, updated_at = excluded.updated_at
    WHERE episodes.user_id = excluded.user_id RETURNING *`).bind(productionId, epId, uid, script, now).first()
}
export const partsOf = async (db, row) => (await db.prepare('SELECT * FROM episode_parts WHERE production_id = ?1 AND ep_id = ?2 AND run_id = ?3 AND user_id = ?4 ORDER BY slot, attempt')
  .bind(row.production_id, row.ep_id, row.run_id, row.user_id).all()).results
/** Requête d'écriture d'une tentative (INSERT OR IGNORE), à lancer seule (insertPart) ou avec d'autres dans un `db.batch`. */
export const partInsert = (db, row, p, now = Date.now()) => db.prepare(`INSERT OR IGNORE INTO episode_parts (production_id, ep_id, run_id, slot, attempt, user_id, job_id, request_id, secs, cost, inputs, text_hash, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`)
  .bind(row.production_id, row.ep_id, p.run, p.slot, p.attempt, row.user_id, p.jobId, row.request_id ?? null, p.secs ?? null, p.cost ?? 0, p.inputs ? JSON.stringify(p.inputs) : null, p.textHash ?? null, now)
export async function insertPart(db, row, p, now = Date.now()) {
  const r = await partInsert(db, row, p, now).run()
  return (r.meta?.changes ?? 0) > 0
}
export const dropParts = (db, row, run, jobIds) => Promise.all(jobIds.map((id) => db.prepare('DELETE FROM episode_parts WHERE production_id = ?1 AND ep_id = ?2 AND run_id = ?3 AND job_id = ?4')
  .bind(row.production_id, row.ep_id, run, id).run()))

const RUN_FIELDS = ['run_id', 'request_id', 'status', 'model', 'resolution', 'ratio', 'seconds', 'source_hash', 'failure', 'failed_part', 'polled_at', 'video_job_id', 'video_key', 'video_url', 'cost']
/**
 * Prise de l'épisode pour une exécution (nouvelle ou reprise), si la ligne est encore celle qu'on a lue (statut, exécution, demande :
 * comparaison atomique dans l'UPDATE) et que la production existe encore (sa suppression, conditionnée à l'absence d'exécution en
 * cours, voir removeProduction, ne peut donc jamais passer entre les deux). La vidéo d'une exécution précédente (épisode prêt, relancé
 * en entier) quitte la vue de l'épisode : elle reste dans Créations. Rend la ligne écrite, ou null si une autre demande est passée
 * entre-temps ou si la production a été supprimée. `next.keep` (reprise, séquence refaite) : la vidéo déjà là reste sur la ligne.
 */
export async function startRun(db, prev, next, now = Date.now()) {
  return db.prepare(`UPDATE episodes SET run_id = ?4, request_id = ?5, status = 'busy', model = ?6, resolution = ?7, ratio = ?8, seconds = ?9, source_hash = ?10,
      failure = NULL, failed_part = NULL, video_job_id = CASE WHEN ?15 = 1 THEN video_job_id END, video_key = CASE WHEN ?15 = 1 THEN video_key END,
      video_url = CASE WHEN ?15 = 1 THEN video_url END, cost = CASE WHEN ?15 = 1 THEN cost ELSE 0 END, polled_at = ?11, updated_at = ?11
    WHERE production_id = ?1 AND ep_id = ?2 AND user_id = ?3 AND status = ?12 AND run_id IS ?13 AND request_id IS ?14
      AND EXISTS (SELECT 1 FROM productions WHERE id = ?1 AND user_id = ?3) RETURNING *`)
    .bind(prev.production_id, prev.ep_id, prev.user_id, next.run, next.request, next.model, next.resolution, next.ratio, next.seconds, next.hash, now, prev.status, prev.run_id, prev.request_id, next.keep ? 1 : 0)
    .first()
}
/**
 * Lancement refusé avant tout débit (solde, places, compte bloqué) : la ligne redevient ce qu'elle était (vidéo précédente comprise),
 * sauf si une autre demande l'a prise.
 */
export async function restoreRun(db, prev, run, request, now = Date.now()) {
  const sets = RUN_FIELDS.map((f, i) => `${f} = ?${i + 6}`).join(', ')
  await db.prepare(`UPDATE episodes SET ${sets}, updated_at = ?${RUN_FIELDS.length + 6} WHERE production_id = ?1 AND ep_id = ?2 AND user_id = ?3 AND run_id = ?4 AND request_id = ?5`)
    .bind(prev.production_id, prev.ep_id, prev.user_id, run, request, ...RUN_FIELDS.map((f) => prev[f] ?? (f === 'cost' ? 0 : null)), now).run()
}
/** Change l'état d'une exécution en cours, seulement si c'est encore la même (exécution et demande) ; rend la ligne ou null. */
export async function settle(db, row, fields, now = Date.now()) {
  const keys = Object.keys(fields)
  const sets = keys.map((k, i) => `${k} = ?${i + 6}`).join(', ')
  return db.prepare(`UPDATE episodes SET ${sets}, updated_at = ?${keys.length + 6}
    WHERE production_id = ?1 AND ep_id = ?2 AND user_id = ?3 AND run_id = ?4 AND request_id IS ?5 AND status IN ('busy', 'assembling') RETURNING *`)
    .bind(row.production_id, row.ep_id, row.user_id, row.run_id, row.request_id, ...keys.map((k) => fields[k]), now).first()
}
/** La lecture peut-elle relire les générations chez le fournisseur ? Une seule par minute et par épisode (comparaison atomique). */
async function claimPoll(db, row, now = Date.now()) {
  const r = await db.prepare('UPDATE episodes SET polled_at = ?5 WHERE production_id = ?1 AND ep_id = ?2 AND user_id = ?3 AND run_id = ?4 AND (polled_at IS NULL OR polled_at <= ?6)')
    .bind(row.production_id, row.ep_id, row.user_id, row.run_id, now, now - POLL_EVERY).run()
  return (r.meta?.changes ?? 0) > 0
}
/** Une exécution en cours empêche la suppression de la production (409). Lecture rapide ; removeProduction décide seule, atomiquement. */
export const runningIn = async (db, uid, productionId) => Boolean(await db.prepare(`SELECT 1 AS x FROM episodes WHERE production_id = ?1 AND user_id = ?2 AND status IN ('busy', 'assembling') LIMIT 1`).bind(productionId, uid).first())

/* Fusions réservées d'avance --------------------------------------------------------------------------------------------------- */

/** Clé de la réservation de la fusion `slot` pour une demande (lancement ou reprise) d'une exécution. */
export const holdKey = (run, slot, request) => `ephold.${run}.${slot}.${request}`
/** Épisode auquel une réservation appartient, gardé avec elle par le Durable Object (`/job/reserve-many`). */
export const holdEpisode = (row) => `${row.production_id}/${row.ep_id}`
/**
 * Rend les fusions réservées et jamais lancées d'une demande arrêtée (échec, vidéo prête, production supprimée), et celles de toutes
 * les autres demandes de l'épisode qui en détiennent encore (une libération précédente en échec, une demande remplacée) : le Durable
 * Object ne garde que celles de la dernière demande qui a réservé, sauf si c'est elle qu'on nomme (voir `/job/hold-release`).
 * `all` (production supprimée) : toutes celles de l'épisode. Rejouable, sans effet la seconde fois ; une erreur est journalisée (rien
 * n'est perdu : un second essai immédiat, puis la prochaine lecture (épisode en échec, ou prêt depuis moins de HOLD_REPLAY_MS),
 * relance, fin d'exécution ou suppression la refait).
 */
export async function releaseHolds(ctx, row, { all = false } = {}) {
  if (!row?.run_id || !row.request_id) return
  const body = { run: row.run_id, request: row.request_id, episode: holdEpisode(row), ...(all ? { all: true } : {}) }
  for (let attempt = 1; attempt <= 2; attempt++) { // un second essai tout de suite : une panne passagère du Durable Object
    try {
      await ctx.acct('/job/hold-release', body)
      return
    } catch (e) {
      if (attempt === 2) console.error('épisode : fusions réservées non rendues', e.message)
    }
  }
}

/** Fenêtre pendant laquelle la lecture rejoue la libération d'un épisode arrêté (prêt ou en échec) : rattrape un appel raté à l'arrêt. */
export const HOLD_REPLAY_MS = 24 * 60 * 60 * 1000

/**
 * DELETE /productions/:id : la production, ses scripts et l'état de ses épisodes partent ensemble (une transaction D1), seulement si
 * aucune exécution n'est en cours à cet instant ; la prise d'un épisode (startRun) exige que la production existe : jamais une
 * exécution payée sans production. Les fusions encore réservées des exécutions arrêtées sont rendues. Rend 'ok', 'running' ou 'not_found'.
 */
export async function removeProduction(ctx, db, uid, id) {
  const idle = `NOT EXISTS (SELECT 1 FROM episodes WHERE production_id = ?1 AND user_id = ?2 AND status IN ('busy', 'assembling'))`
  const gone = 'NOT EXISTS (SELECT 1 FROM productions WHERE id = ?1 AND user_id = ?2)'
  const [runs, prod] = await db.batch([
    db.prepare(`SELECT production_id, ep_id, run_id, request_id FROM episodes WHERE production_id = ?1 AND user_id = ?2 AND run_id IS NOT NULL AND ${idle}`).bind(id, uid),
    db.prepare(`DELETE FROM productions WHERE id = ?1 AND user_id = ?2 AND ${idle}`).bind(id, uid),
    db.prepare(`DELETE FROM episode_parts WHERE production_id = ?1 AND user_id = ?2 AND ${gone}`).bind(id, uid),
    db.prepare(`DELETE FROM episodes WHERE production_id = ?1 AND user_id = ?2 AND ${gone}`).bind(id, uid),
  ])
  if (!((prod?.meta?.changes ?? 0) > 0)) return (await getProduction(db, uid, id)) ? 'running' : 'not_found'
  for (const r of runs?.results ?? []) await releaseHolds(ctx, r, { all: true }) // production supprimée : plus aucune exécution possible
  return 'ok'
}

const digest = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
/** Empreinte du titre et du résumé d'un épisode (et de ses fichiers joints, s'il en a) : changée, la vidéo vient d'une version précédente de la saison. */
export const sourceHash = (ep) => digest(`${ep?.title ?? ''}\n${ep?.summary ?? ''}${ep?.files?.length ? `\n${ep.files.join(',')}` : ''}`)
/**
 * Vidéo faceless et conte animé : l'empreinte couvre aussi le script (nettoyé, sans les espaces au bord), pour qu'un script modifié
 * après le lancement rende la vidéo « à régénérer » (`stale`). Elle porte un préfixe de version : les lignes d'avant gardent une
 * empreinte sans préfixe (titre et résumé seuls), toujours comparée avec l'ancienne formule ; aucune ne devient `stale` au
 * déploiement, et il n’y a pas de migration. Forme : `v2:` + empreinte du titre et du résumé (sourceHash, 16 caractères) + empreinte
 * du script (16) ; la première moitié dit à une reprise quels titre et résumé ont servi aux parties déjà faites (voir resumeHash).
 */
export const SOURCE_V2 = 'v2:'
export const scriptedHash = async (ep, script) => `${SOURCE_V2}${await sourceHash(ep)}${await digest(cleanScript(script ?? '').trim())}`
/**
 * Podcast et série : la description et le script, sans le titre (il ne se voit ni ne s'entend dans la vidéo : le corriger ne la périme
 * pas). Les lignes d'avant gardent leur empreinte sans préfixe (titre et résumé), comparée avec l'ancienne formule.
 */
const SOURCE_V3 = 'v3:'
const showHash = async (ep, script) => `${SOURCE_V3}${await digest(ep?.summary ?? '')}${await digest(cleanScript(script ?? '').trim())}`
/** Empreinte gardée au lancement d'une exécution. */
export const launchHash = (kind, ep, script) => (isDirect(kind) ? scriptedHash(ep, script) : showHash(ep, script))
/**
 * Vidéo reprise qui mêle deux versions (des parties gardées faites d’un autre texte que l’actuel) : une marque qui n’est jamais
 * l’empreinte d’un épisode (toujours `stale`, même si le texte d’avant est remis), suivie de l’empreinte du titre et du résumé de
 * ses parties (`v2:mixed:<sourceHash>`) ; sans elle (`v2:mixed`), ces parties n’ont pas toutes les mêmes.
 */
export const MIXED = `${SOURCE_V2}mixed`
/**
 * Empreinte du titre et du résumé qui ont servi aux parties d’une exécution, lue dans l’empreinte gardée : ancienne forme (titre et
 * résumé seuls), `v2:` ou marque d’une vidéo mêlée. null : ligne sans empreinte (rien à comparer) ; MIXED : inconnue.
 */
function sourceOf(stored) {
  if (!stored) return null
  if (!stored.startsWith(SOURCE_V2)) return stored
  if (stored === MIXED) return MIXED
  if (stored.startsWith(`${MIXED}:`)) return stored.slice(MIXED.length + 1)
  return stored.slice(SOURCE_V2.length, SOURCE_V2.length + 16)
}
/**
 * Empreinte gardée par la reprise d’une vidéo faceless ou d’un conte animé, décidée sur ce que la reprise garde. `kept` : une valeur
 * par partie gardée telle quelle (clip, voix ou image terminée ou en cours), vraie si elle a été faite du texte actuel (empreinte de
 * sa tentative égale à celle du texte actuel). Rien de gardé, ou tout gardé fait du texte, du titre et du résumé actuels : l’empreinte
 * du script actuel, comme un lancement (vidéo à jour). Sinon la vidéo mêle deux versions : MIXED (voir plus haut), qu’aucun script
 * remis tel qu’il était n’efface ; seule une relance complète (`fresh`) ou une reprise qui ne garde plus rien d’un autre texte la
 * rend à jour. Vaut aussi pour les lignes d’avant (empreinte sans préfixe, ou aucune) : leurs tentatives ont la même empreinte de texte.
 * `redone` : nombre de parties que la reprise refait. Aucune (seul l’assemblage ou les fusions repartent) : la vidéo est faite des
 * mêmes parties que l’exécution d’avant, son empreinte gardée la décrit toujours ; elle reste telle quelle (un titre changé puis remis
 * entre deux fusions échouées ne la rend pas « à régénérer » pour toujours), sauf vidéo mêlée dont toutes les parties gardées sont
 * faites du texte, du titre et du résumé actuels (script remis comme elles) : à jour, comme plus haut. Sauf aussi ligne d’avant (empreinte sans préfixe, ou aucune) :
 * son empreinte ignore le script, la reprise la recalcule comme plus haut (ses parties gardées d’un autre script : MIXED).
 */
export async function resumeHash(kind, ep, script, row, kept, redone = null) {
  const stored = String(row?.source_hash ?? '')
  if (redone === 0 && stored.startsWith(SOURCE_V2)) {
    // Vidéo mêlée dont toutes les parties sont faites du texte, du titre et du résumé actuels : à jour ; sinon la marque reste.
    if (stored.startsWith(`${MIXED}:`) && kept.every(Boolean) && sourceOf(stored) === (await sourceHash(ep))) return launchHash(kind, ep, script)
    return stored
  }
  const launched = await launchHash(kind, ep, script)
  if (!kept.length) return launched
  const source = await sourceHash(ep)
  const was = sourceOf(row?.source_hash)
  const same = was == null || was === source
  if (same && kept.every(Boolean)) return launched
  return same ? `${MIXED}:${source}` : MIXED
}
/**
 * La même chose pour un podcast ou une série, sur le script seul : les parties gardées toutes faites du script actuel, la vidéo est à jour ;
 * sinon elle mêle deux versions (MIXED). Rien de refait (`redone` 0) : l'empreinte gardée décrit toujours la vidéo, si elle couvre le script.
 */
export async function showResumeHash(ep, script, row, kept, redone = null) {
  if (kept.every(Boolean)) return showHash(ep, script)
  const stored = String(row?.source_hash ?? '')
  return redone === 0 && stored.startsWith(SOURCE_V3) ? stored : MIXED
}
/**
 * Empreinte actuelle d'un épisode, calculée avec la formule de celle que sa ligne garde (`source_hash`, préfixée ou non) : différente,
 * la vidéo vient d'une version précédente (`stale`). null si l'épisode n'est plus dans la saison.
 */
export const currentHash = (row, ep) => (!ep ? null : String(row?.source_hash ?? '').startsWith(SOURCE_V3) ? showHash(ep, row.script) : String(row?.source_hash ?? '').startsWith(SOURCE_V2) ? scriptedHash(ep, row.script) : sourceHash(ep))
/**
 * Séquence refaite : la ligne garde deux empreintes, « nouvelle<ancienne ». La nouvelle devient celle de l'épisode une fois la vidéo prête ;
 * l'ancienne revient si le clip échoue, avec la vidéo d'avant.
 */
const REDO = '<'
const hashOf = (stored) => (stored ? String(stored).split(REDO)[0] : stored)
/** Une séquence est-elle en train d'être refaite, avec une vidéo à laquelle revenir ? */
const redoing = (row) => Boolean(row.video_job_id) && String(row.source_hash ?? '').includes(REDO)
/** Empreinte de la partie du script d'un clip (gardée avec sa tentative). */
export const textHash = (text) => digest(String(text ?? ''))

/* État d'une exécution ------------------------------------------------------------------------------------------------------ */

export const readJob = (ctx, id) => ctx.read(`/job/get?id=${encodeURIComponent(id)}`)
export const output = (job) => job?.outputs?.[0] ?? null
/** État d'une tentative d'après sa génération : todo (aucune), pending (réservation en cours), queued, running, done, failed, lost. */
export function stateOf(row, job, now) {
  if (!row) return 'todo'
  if (!job) return now - row.created_at > LOST_AFTER ? 'lost' : 'pending'
  if (job.status === 'COMPLETED') return 'done'
  if (job.status === 'FAILED' || job.status === 'CANCELED') return 'failed'
  if (job.submitting) return 'pending'
  return job.status === 'IN_PROGRESS' ? 'running' : 'queued'
}
export const failureOf = (job) => (job?.status === 'CANCELED' ? 'canceled' : job?.failure === 'timeout' ? 'provider' : job?.failure ?? null)
/** Âge (ms) d'une tentative en cours, pour l'avancement affiché par le site : une durée, car l'horloge du navigateur peut différer. */
export const ageOf = (x, now = Date.now()) => (['pending', 'queued', 'running'].includes(x.status) && x.row?.created_at ? { age: Math.max(0, now - x.row.created_at) } : {})
const sameInputs = (row, inputs) => row.inputs === JSON.stringify(inputs)
/** Fichier d'une sortie encore présent dans R2 ? (Sans clé : adresse du fournisseur, rien à vérifier ; sans bucket : rien à vérifier.) */
export const present = async (env, o) => !o?.key || !env.FILES?.head || Boolean(await env.FILES.head(o.key))

/**
 * Où en est l'exécution d'un épisode : chaque clip (dernière tentative) et chaque fusion (tentative faite pour les entrées actuelles),
 * avec leur génération lue dans le Durable Object, ce qui a été payé et remboursé. `poll` : les générations actives sont relues chez
 * le fournisseur (advanceJob) ; `files` : les sorties terminées sont cherchées dans R2 (`missing` si elles n'y sont plus).
 * Exécution « Images + voix off » (`stills:<voix>`) : voir stillsRunState (`production` et `ep` servent à repérer les refus).
 * Le nombre de clips est celui des tentatives écrites (la ligne ne garde que la durée totale) ; aucune (lancement coupé avant la première) :
 * `clips`, celui demandé, sinon le moins possible.
 */
async function runState(ctx, db, row, { poll = false, files = false, production = null, ep = null, clips: asked } = {}) {
  if (isStills(row.model)) return stillsRunState(ctx, db, row, { poll, files: files ? 'view' : null, production, ep })
  const now = Date.now()
  const rows = await partsOf(db, row)
  const planned = (clips) => episodePlan({ modelId: row.model, resolution: row.resolution, seconds: row.seconds, clips })
  const written = planned(clipCount(rows) ?? asked)
  const plan = written.ok ? written : planned()
  const jobs = new Map(await Promise.all(rows.map(async (r) => [r.job_id, await readJob(ctx, r.job_id)])))
  if (poll) {
    for (const [id, job] of jobs) {
      if (!job || !isActive(job)) continue
      try {
        jobs.set(id, (await advanceJob({ env: ctx.env, acct: ctx.acct, accountId: ctx.uid, origin: job.origin ?? ctx.origin, job })).job)
      } catch (e) {
        console.error('épisode : suivi', job.provider ?? 'fal', e.message) // erreur passagère : au prochain suivi
      }
    }
  }
  const latest = (slot, pick = () => true) => rows.filter((r) => r.slot === slot && pick(r)).at(-1) ?? null
  // Dernière tentative d'un clip. Une séquence refaite sans succès, lors d'une demande passée, laisse la place à celle d'avant.
  const clipRow = (slot) => {
    const at = (r) => stateOf(r, jobs.get(r.job_id) ?? null, now)
    const r = latest(slot)
    const past = r && (row.status === 'ready' || r.request_id !== row.request_id)
    return (past && ['failed', 'lost'].includes(at(r)) && latest(slot, (x) => at(x) === 'done')) || r
  }
  const attempts = (slot) => rows.filter((r) => r.slot === slot).reduce((n, r) => Math.max(n, r.attempt), 0)
  const clips = []
  for (const [index, p] of (plan.ok ? plan.parts : []).entries()) {
    const r = clipRow(`p${index}`)
    const job = r ? jobs.get(r.job_id) ?? null : null
    let status = stateOf(r, job, now)
    if (status === 'done' && files && !(await present(ctx.env, output(job)))) status = 'missing'
    clips.push({ index, slot: `p${index}`, secs: p.secs, cost: p.cost, row: r, job, status, attempts: attempts(`p${index}`) })
  }
  const merges = []
  let prev = null
  for (const [index, m] of (plan.ok ? plan.merges : []).entries()) {
    const ins = [...(m.previous ? [prev] : []), ...m.clips.map((i) => clips[i])]
    const ready = ins.every((x) => x?.status === 'done')
    const inputs = ready ? ins.map((x) => x.job.id) : null
    const r = inputs ? latest(`m${index}`, (x) => sameInputs(x, inputs)) : null
    const job = r ? jobs.get(r.job_id) ?? null : null
    let status = ready ? stateOf(r, job, now) : 'waiting'
    if (status === 'done' && files && !(await present(ctx.env, output(job)))) status = 'missing'
    prev = { index, slot: `m${index}`, cost: m.cost, inputs, ins, row: r, job, status, attempts: attempts(`m${index}`) }
    merges.push(prev)
  }
  let paid = 0
  let refunded = 0
  for (const job of jobs.values()) {
    if (!job) continue
    paid += (job.cost ?? 0) - (job.refund ?? 0)
    refunded += job.refund ?? 0
  }
  const final = plan.ok ? (merges.length ? merges.at(-1) : clips[0]) : null
  // Dernière génération terminée mais jamais copiée dans R2, quand l'épisode a échoué pour cela ou qu'une reprise l'a suivie : elle est
  // à refaire (sa sortie n'est que l'adresse temporaire du fournisseur). Pendant l'exécution qui l'a produite, la lecture retente la copie.
  if (files && final?.status === 'done' && !output(final.job)?.stored && (row.status === 'failed' || final.row?.request_id !== row.request_id)) final.status = 'missing'
  // Clips refusés par le modèle pour leur contenu dont la partie du script (enregistré) n'a pas changé depuis : les relancer
  // renverrait le même texte, refusé de nouveau. La reprise les refuse tant que l'utilisateur n'a pas modifié ces parties.
  const refused = []
  const flagged = clips.filter((c) => c.status === 'failed' && failureOf(c.job) === 'moderation' && c.row?.text_hash)
  const texts = flagged.length ? splitScript(row.script ?? '', plan.parts.map((p) => p.secs)) : null
  for (const c of flagged) if (texts && (await textHash(texts[c.index])) === c.row.text_hash) refused.push(c.index)
  return { plan, clips, merges, final, paid: round(paid), refunded: round(refunded), refused }
}

/** Nombre de clips d'une exécution, d'après ses tentatives (`p0`, `p1`…) ; undefined sans aucune. */
export const clipCount = (rows) => rows.reduce((n, r) => (/^p\d+$/.test(r.slot) ? Math.max(n, Number(r.slot.slice(1)) + 1) : n), 0) || undefined

/**
 * Séquences des podcasts prêts, pour les montrer et en refaire une : Map ep_id → [{ index, secs }] (`epId` : celui-là seul). Une lecture
 * de D1, sans relire les générations. Un seul clip, ou une vidéo d'avant au découpage inconnu aujourd'hui : absent.
 */
async function readySequences(db, uid, productionId, epId = null) {
  const { results } = await db.prepare(`SELECT p.ep_id, p.slot, MAX(p.secs) AS secs FROM episode_parts p
      JOIN episodes e ON e.production_id = p.production_id AND e.ep_id = p.ep_id AND e.run_id = p.run_id AND e.user_id = p.user_id
    WHERE p.production_id = ?1 AND p.user_id = ?2 AND e.status = 'ready' AND p.slot LIKE 'p%' AND (?3 IS NULL OR p.ep_id = ?3)
    GROUP BY p.ep_id, p.slot`).bind(productionId, uid, epId).all()
  const byEp = new Map()
  for (const r of results) byEp.set(r.ep_id, [...(byEp.get(r.ep_id) ?? []), { index: Number(r.slot.slice(1)), secs: r.secs }])
  for (const [id, parts] of byEp) {
    if (parts.length < 2 || !PODCAST_SEQUENCES.includes(parts.length)) byEp.delete(id)
    else parts.sort((a, b) => a.index - b.index)
  }
  return byEp
}

// Fusion encore utilisable telle quelle : terminée, ou en cours avec les entrées actuelles (elle se terminera sans être relancée).
const KEPT = ['done', 'pending', 'queued', 'running']
const IN_FLIGHT = ['pending', 'queued', 'running']
/**
 * Reste à payer pour reprendre : clips échoués, annulés, perdus ou absents de R2, et fusions qui partiront sous la reprise : celles
 * dont une entrée change (clip refait, fusion précédente refaite), et celles jamais lancées, échouées, perdues ou absentes de R2
 * (`mergeSlots`, `merges`). Les fusions encore en attente, en file ou en cours sous l'ancienne demande (`inflight`) se termineront
 * sans doute telles quelles, mais si elles échouent la reprise les refait : elles sont réservées aussi (devis = plafond), et leur
 * réservation est rendue à la fin de l'exécution si elles n'ont pas été relancées. Ainsi le débit d'une reprise ne dépasse jamais son
 * devis, et aucune fusion ne part sur un débit ordinaire. `holdSlots` : tous les rangs réservés au lancement de la reprise.
 */
function leftToDo(st) {
  const redo = new Set(st.clips.filter((c) => ['todo', 'failed', 'lost', 'missing'].includes(c.status)).map((c) => c.index))
  const mergeSlots = []
  const inflight = []
  let broken = false
  for (const [k, m] of st.merges.entries()) {
    broken = broken || st.plan.merges[k].clips.some((i) => redo.has(i)) || !KEPT.includes(m.status)
    if (broken) mergeSlots.push(k)
    else if (IN_FLIGHT.includes(m.status)) inflight.push(k)
  }
  const holdSlots = [...mergeSlots, ...inflight].sort((a, b) => a - b)
  const cost = round(st.clips.filter((c) => redo.has(c.index)).reduce((n, c) => n + c.cost, 0) + holdSlots.length * mergeCost())
  return { clips: [...redo], merges: mergeSlots.length, mergeSlots, inflight: inflight.length, holdSlots, cost }
}

/**
 * Ce que l'API rend d'un épisode (voir le README). `st` : l'état de l'exécution, quand il a été lu. `extra` : vidéo « Images + voix
 * off » prête (images remplacées, voir stillsDone). `hash` : l'empreinte actuelle (currentHash) ; différente de celle gardée au
 * lancement, ou épisode retiré de la saison : `stale`. `parts` : les séquences d'un podcast prêt (readySequences). `redo` : le rang de
 * celle qui est en train d'être refaite.
 */
function viewOf(row, { st = null, ep = null, hash = null, extra = null, parts = null } = {}) {
  const run = row.run_id ? { id: row.run_id, model: row.model, resolution: row.resolution, ratio: row.ratio, seconds: row.seconds } : null
  const v = {
    id: row.ep_id, status: row.status, script: row.script ?? '', scriptAt: row.script_at ?? null, run, requestId: row.request_id ?? null,
    video: row.video_url ? { url: row.video_url, key: row.video_key, jobId: row.video_job_id } : null,
    failure: row.failure ?? null, failedPart: row.failed_part ?? null, cost: row.cost ?? 0,
    stale: Boolean(row.source_hash && (!ep || (hash && hash !== hashOf(row.source_hash)))), updatedAt: row.updated_at,
  }
  if (isStills(row.model)) return stillsViewOf(v, row, st, extra)
  if (st) {
    const item = (x) => ({ index: x.index, status: x.status, jobId: x.job?.id ?? x.row?.job_id ?? null, failure: x.status === 'failed' ? failureOf(x.job) : null, ...(x.secs ? { secs: x.secs } : {}), ...ageOf(x) })
    v.parts = st.clips.map(item)
    v.merges = st.merges.map(item)
    if (st.clips.length > 1) v.run.sequences = st.clips.length
    if (ACTIVE.includes(row.status) && redoing(row)) v.redo = st.clips.find((c) => c.row?.request_id === row.request_id)?.index ?? null
    v.paid = st.paid
    v.refunded = st.refunded
    if (row.status === 'failed') {
      const left = leftToDo(st)
      v.resume = { cost: left.cost, parts: left.clips.length, merges: left.merges, ...(left.inflight ? { inflight: left.inflight } : {}), ...(st.refused?.length ? { refused: st.refused } : {}) }
    }
  } else if (parts && row.status === 'ready') {
    v.parts = parts.map((p) => ({ ...p, status: 'done' }))
    v.run.sequences = parts.length
  }
  return v
}

/* Avancement ---------------------------------------------------------------------------------------------------------------- */

/** Les versions d'une pub ont une lettre (20 au plus) : A, B, C… */
const versionOf = (n) => (n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : String(n))
export const epNumber = (production, epId) => production.data.season.findIndex((e) => e.id === epId) + 1
/**
 * Nom de la vidéo d'un épisode dans Créations : « Nom de la série · Épisode N ». Vidéo faceless ou animation sans nom de série (une
 * vidéo ou un épisode fait seul) : son titre et son unité, « Leuk et le puits · Épisode 2 », « Le marché · Vidéo 3 », ou « Épisode 2 »
 * sans titre (jamais « Sans titre »). Pub produit : « Pub · Version A ».
 */
export function label(production, row) {
  const n = production ? epNumber(production, row.ep_id) : row.ep_id
  const name = one(production?.title)
  if (production?.kind === 'pub') return `${name || 'Pub'} · Version ${versionOf(n)}`
  const told = production ? NARRATED[production.kind] : null
  if (!told || name) return `${name || 'Sans titre'} · Épisode ${n}`
  const title = one(production.data.season.find((e) => e.id === row.ep_id)?.title)
  return `${title ? `${title} · ` : ''}${told.shown} ${n}`
}

/**
 * Fait avancer une exécution en cours, sans jamais rien faire deux fois (rejouable par le webhook, la lecture, plusieurs à la fois) :
 * un clip échoué, annulé ou perdu → épisode `failed` (les autres clips continuent et restent payés) ; entrées d'une fusion prêtes et
 * présentes dans R2 → fusion lancée (tentative écrite dans D1 d'abord, clé de demande propre, réservation prise) ; dernière génération
 * terminée et copiée dans R2 → `ready`. L'exécution arrêtée (échec ou vidéo prête) rend ses fusions réservées jamais lancées. Rend la
 * ligne à jour. Séquence refaite dont le clip échoue : l'épisode revient à sa vidéo d'avant (`ready`, avec `failure` et `failed_part`) ;
 * une fusion qui échoue ensuite le laisse en échec, le nouveau clip étant payé : la reprise ne refait qu'elle. `own` : passage de la demande qui vient de lancer ou reprendre l'exécution, après sa réservation (generateEpisode).
 */
export async function advanceEpisode(ctx, db, row, { poll = false, production = null, own = false } = {}) {
  if (!row || !ACTIVE.includes(row.status)) return row
  if (isStills(row.model)) return advanceStills(ctx, db, row, { poll, production, own })
  const st = await runState(ctx, db, row, { poll, files: true })
  const { stop, fail } = stopper(ctx, db, row)
  if (!st.plan.ok) return fail('unavailable')
  // Juste après le lancement ou la reprise (`busy`, moins de LOST_AFTER), la demande qui l'a fait écrit encore ses tentatives : un clip
  // sans tentative, ou dont la dernière (échouée, perdue, absente de R2) date d'une demande précédente, attend la sienne. Sans cela,
  // un webhook d'un ancien clip ou une lecture passés entre la prise et l'écriture des tentatives mettraient l'épisode en échec alors
  // que la reprise réserve et envoie ses clips.
  const fresh = row.status === 'busy' && Date.now() - row.updated_at < LOST_AFTER
  const waits = (c) => c.status === 'todo' || (fresh && ['failed', 'lost', 'missing'].includes(c.status) && c.row?.request_id !== row.request_id)
  // Séquence refaite : rien n'est encore parti tant que la dernière génération est celle de la vidéo d'avant.
  const back = (failure, part) => stop({ status: 'ready', failure, failed_part: part, source_hash: row.source_hash.split(REDO)[1] || null })
  if (redoing(row) && st.final?.status === 'done' && st.final.job.id === row.video_job_id) return fresh ? row : back('lost', null)
  // Son nouveau clip d'abord : échoué, retour à la vidéo d'avant ; en cours, on l'attend, même si une autre séquence n'est plus dans R2.
  const mine = redoing(row) ? st.clips.find((c) => c.row?.request_id === row.request_id) : null
  if (mine && ['failed', 'lost'].includes(mine.status)) return back(mine.status === 'failed' ? 'part_failed' : 'lost', mine.index)
  if (mine && ['pending', 'queued', 'running'].includes(mine.status)) return row
  const bad = st.clips.find((c) => (waits(c) ? !fresh : ['failed', 'lost', 'missing'].includes(c.status)))
  if (bad) return fail(bad.status === 'failed' ? 'part_failed' : bad.status === 'missing' ? 'missing' : 'lost', bad.index)
  if (st.clips.some(waits)) return row
  // Une génération de la demande actuelle est réservée : la réservation groupée (clips et fusions, tout ou rien) a eu lieu.
  const reserved = [...st.clips, ...st.merges].some((x) => x.job && x.row?.request_id === row.request_id)
  const limits = episodeLimits(ctx.env)
  for (const m of st.merges) {
    if (m.status === 'done') continue
    if (m.status === 'waiting' || m.status === 'pending' || m.status === 'queued' || m.status === 'running') return row
    // Fusion échouée (ou annulée) sous la demande actuelle : l'épisode échoue ; sous une demande précédente : la reprise la refait.
    if (m.status === 'failed' && m.row.request_id === row.request_id) return fail('merge_failed')
    // À lancer (aucune tentative pour ces entrées, tentative jamais réservée, sortie absente de R2, ou échouée avant cette reprise).
    // Reprise qui ne refait que des fusions, juste prise (`fresh`) et pas encore réservée : seule la demande qui l'a faite les lance,
    // après sa réservation ; un autre passage (lecture, webhook, réveil) attend, sans rien écrire ni débiter.
    if (fresh && !own && !reserved) return row
    // Chaque entrée doit encore être dans R2.
    for (const x of m.ins) {
      if (!(await present(ctx.env, output(x.job)))) return fail('missing', x.secs ? x.index : null)
    }
    const urls = m.ins.map((x) => output(x.job)?.url)
    if (urls.some((u) => typeof u !== 'string')) return fail('missing')
    const attempt = m.attempts + 1
    const jobId = crypto.randomUUID()
    if (!(await insertPart(db, row, { run: row.run_id, slot: m.slot, attempt, jobId, cost: m.cost, inputs: m.inputs }))) return row // une autre lecture la lance
    const stages = st.merges.length
    production ??= await getProduction(db, row.user_id, row.production_id) // webhook : la production n'est pas encore lue
    const req = { kind: 'tool', modelId: MERGE_TOOL, inputs: { videos: urls }, requestId: `ep.${row.run_id}.${m.slot}.a${attempt}` }
    const name = `${label(production, row)}${stages > 1 && m.index < stages - 1 ? ` · assemblage ${m.index + 1}/${stages}` : ''}`
    const r = await createJob(ctx, req, {
      trusted: urls, jobId, episode: { production: row.production_id, ep: row.ep_id, run: row.run_id, slot: m.slot }, label: name, max: limits.parts, strict: true,
      hold: holdKey(row.run_id, m.slot, row.request_id), // réservée au lancement (ou à la reprise) de l'exécution : pas de nouveau débit
    })
    if (r.status === 402) return fail('insufficient')
    if (r.status === 429) return row // places d'épisode toutes prises : la tentative sera reprise (perdue, sans débit) au prochain passage
    if (r.status === 409) {
      // Réservation de la fusion pas encore faite (`hold_pending`) ou plus utilisable (`hold_unusable`) : rien n'est débité, la tentative
      // (jamais réservée) est retirée. Juste après une reprise, un autre passage réessaiera ; sinon l'épisode échoue (relançable).
      await dropParts(db, row, row.run_id, [jobId])
      const pending = r.body?.error === 'hold_pending'
      if (pending && fresh && !own) return row
      return fail(m.status === 'missing' ? 'missing' : pending ? 'lost' : 'merge_failed')
    }
    // Refus avant débit (adresse, compte bloqué, modération), ou envoi refusé par le fournisseur (502, 422 `moderation` : génération
    // échouée et remboursée par submitJob) : l'épisode échoue tout de suite et rend ses réservations restantes, sans attendre une lecture.
    if (r.status >= 400) return fail('merge_failed')
    if (row.status === 'busy') return (await settle(db, row, { status: 'assembling' })) ?? row
    return row
  }
  // Tout est terminé : la dernière génération est la vidéo de l'épisode, une fois copiée dans R2.
  return finishRun(ctx, row, st.final, st.paid, { poll, stop, fail })
}

/**
 * Arrêt d'une exécution en cours (`stop` : état écrit si c'est encore la même exécution et la même demande, puis réservations jamais
 * prises rendues ; `fail` : en échec). Partagé par les deux moteurs.
 */
export function stopper(ctx, db, row) {
  const stop = async (fields) => {
    const done = await settle(db, row, fields)
    if (done) await releaseHolds(ctx, done) // seulement par le passage qui a arrêté l'exécution (les autres trouvent la ligne changée)
    return done ?? row
  }
  return { stop, fail: (failure, part = null) => stop({ status: 'failed', failure, failed_part: part }) }
}

/**
 * Dernière génération terminée (`final` : { job, row, index?, secs? }, la dernière fusion ou l'assemblage) : l'épisode est `ready`
 * une fois sa vidéo copiée dans R2 (copie retentée par la lecture, au plus une fois par minute ; abandon après STORE_GIVE_UP).
 * `paid` : ce que l'exécution a coûté. Partagé par les deux moteurs.
 */
export async function finishRun(ctx, row, final, paid, { poll, stop, fail }) {
  let o = output(final.job)
  if (o && !o.stored && poll && ctx.env.FILES) {
    // Copie dans R2 échouée à la fin de la génération (fichier trop gros pour la mémoire, panne) : nouvel essai, au plus une fois par minute.
    const outputs = await storeOutputs({ bucket: ctx.env.FILES, origin: final.job.origin ?? ctx.origin, accountId: ctx.uid, jobId: final.job.id, outputs: final.job.outputs })
    if (outputs[0]?.stored) {
      const put = await ctx.acct('/job/put', { ...final.job, outputs })
      if (put.ok !== false) o = outputs[0]
    }
  }
  if (!o?.stored || !o.key) {
    // Copie toujours en échec : au-delà de STORE_GIVE_UP après la fin de la génération, l'épisode échoue (relançable, supprimable).
    const since = final.job?.finishedAt ?? final.row?.created_at ?? row.updated_at
    if (Date.now() - since > STORE_GIVE_UP) return fail('store_failed', final.secs ? final.index : null)
    return row
  }
  return stop({ status: 'ready', video_job_id: final.job.id, video_key: o.key, video_url: o.url, cost: paid, failure: null, failed_part: null, source_hash: hashOf(row.source_hash) ?? null })
}

/** Webhook de fal : une génération d'épisode vient de se terminer ; l'épisode avance (fusion suivante, vidéo prête, échec). */
export async function episodeHook(ctx, db, job) {
  const e = job?.episode
  if (!e || isActive(job) || !db) return
  const row = await getEpisode(db, ctx.uid, e.production, e.ep)
  if (!row || row.run_id !== e.run) return
  await advanceEpisode(ctx, db, row)
}

/** Séquences demandées pour cette exécution, tant que le podcast a gardé sa durée ; undefined : une seule, ou on ne sait pas (voir runState). */
function askedClips({ kind, data }, row) {
  const n = sequencesOf(kind, data)
  return n > 1 && episodeSeconds(kind, data, row.model) === row.seconds ? n : undefined
}

/* Routes (appelées par index.js, qui a vérifié la production) -------------------------------------------------------------- */

/**
 * Durée d'une vidéo faite avec ce modèle (voir episodeSeconds) et nombre de clips : un seul, ou les séquences d'un podcast. `CLIP_SECONDS_OF` : une fonction que seuls les tests donnent, pour
 * lancer une vidéo d'avant, en plusieurs clips : celles déjà lancées se terminent encore ici (fusions, reprises, remboursements).
 */
function lengthOf(env, kind, data, modelId) {
  const seconds = env.CLIP_SECONDS_OF?.(kind, data, modelId)
  return seconds == null ? { seconds: episodeSeconds(kind, data, modelId), clips: sequencesOf(kind, data) } : { seconds }
}

/** Devis de chaque modèle et résolution, chacun pour la durée qu'il ferait (`seconds`, voir episodeSeconds), avec ce qui l'empêcherait (plafonds, fournisseur). */
function quotes(env, kind, data) {
  const limits = episodeLimits(env)
  return Object.fromEntries(episodeModelsFor(kind).map((m) => [m.id, Object.fromEntries(m.caps.resolutions.map((res) => {
    const { seconds, clips } = lengthOf(env, kind, data, m.id)
    const p = episodePlan({ modelId: m.id, resolution: res, seconds, clips })
    if (!p.ok) return [res, { seconds, cost: null, parts: 0, merges: 0, ok: false, error: p.error }]
    const error = !providerReady(env, m) ? 'provider_unavailable'
      : p.parts.length > limits.parts ? 'too_many_parts' : p.parts.some((x) => x.cost > limits.job) ? 'clip_too_expensive' : p.cost > limits.cost ? 'too_expensive' : null
    return [res, { seconds, cost: p.cost, parts: p.parts.length, merges: p.merges.length, ok: !error, ...(error ? { error } : {}) }]
  }))]))
}

/**
 * GET /productions/:id/episodes : l'état de chaque épisode qui a un script ou une exécution (les exécutions en cours avancent au passage :
 * fusions lancées, échec ou vidéo prête ; relues chez le fournisseur au plus une fois par minute), les modèles proposés et le devis de
 * chacun pour la durée qu'il ferait.
 */
export async function listEpisodesView(ctx, db, production) {
  const rows = await listEpisodes(db, ctx.uid, production.id)
  const season = new Map(production.data.season.map((e) => [e.id, e]))
  const episodes = []
  const sequences = production.kind === 'podcast' && rows.length ? await readySequences(db, ctx.uid, production.id) : new Map()
  for (let row of rows) {
    let st = null
    let extra = null
    const ep = season.get(row.ep_id) ?? null
    if (ACTIVE.includes(row.status)) {
      const poll = await claimPoll(db, row)
      row = await advanceEpisode(ctx, db, row, { poll, production })
    }
    // Exécution arrêtée (en échec, ou prête dans les HOLD_REPLAY_MS qui suivent) : ses fusions réservées sont rendues — déjà fait à
    // l'arrêt, rejoué ici si cet appel avait échoué ; sans effet la seconde fois.
    if (row.run_id && (row.status === 'failed' || (row.status === 'ready' && Date.now() - row.updated_at < HOLD_REPLAY_MS))) await releaseHolds(ctx, row)
    if (ACTIVE.includes(row.status) || row.status === 'failed') st = row.run_id ? await runState(ctx, db, row, { files: row.status === 'failed', production, ep, clips: askedClips(production, row) }) : null
    else if (row.status === 'ready' && isStills(row.model)) extra = await stillsDone(db, row) // images remplacées (lecture D1 seule)
    // Prêt à l'instant, par cette lecture : ses séquences n'étaient pas encore dans la première requête.
    const parts = production.kind !== 'podcast' || row.status !== 'ready' ? null
      : sequences.get(row.ep_id) ?? (rows.find((r) => r.ep_id === row.ep_id).status === 'ready' ? null : (await readySequences(db, ctx.uid, production.id, row.ep_id)).get(row.ep_id) ?? null)
    episodes.push(viewOf(row, { st, ep, hash: await currentHash(row, ep), extra, parts }))
  }
  const kind = production.kind
  const limits = episodeLimits(ctx.env)
  const narrated = isNarrated(kind)
  const clips = episodeModelsFor(kind).map((m) => ({ ...episodeModelView(m), engine: 'clips', available: providerReady(ctx.env, m), defaultResolution: defaultResolution(kind, m) }))
  // Vidéo faceless et conte animé : « Images + voix off » (moteur `stills`, pseudo-modèle `stills`) d'abord et par défaut, puis les
  // clips animés.
  return out(200, {
    episodes,
    defaultModel: narrated ? STILLS_ENGINE.id : EPISODE_DEFAULT_MODEL,
    models: narrated ? [...stillsModels(ctx.env, kind), ...clips] : clips,
    quotes: { ...(narrated ? { [STILLS_ENGINE.id]: stillsQuotesFor(ctx.env, kind, episodeSeconds(kind, production.data, STILLS_ENGINE.id)) } : {}), ...quotes(ctx.env, kind, production.data) },
    limits: { cost: limits.cost, parts: limits.parts, clip: limits.job, script: scriptMax(kind), ...(narrated ? { stills: limits.stills } : {}) },
    storage: Boolean(ctx.env.FILES),
  })
}

const findEp = (production, epId) => production.data.season.find((e) => e.id === epId) ?? null

/** Contrôles communs aux routes d'un épisode : `kind` qui se génère, épisode présent dans la saison. */
export function episodeOf(production, epId) {
  if (!generable(production.kind)) return { error: out(400, { error: 'not_generable' }) }
  const ep = findEp(production, epId)
  return ep ? { ep } : { error: out(404, { error: 'episode_not_found' }) }
}

/** PUT /productions/:id/episodes/:ep/script { script } : le script écrit (ou modifié) par l'utilisateur. Vide : effacé. */
export async function putScript(ctx, db, production, epId, body) {
  const { ep, error } = episodeOf(production, epId)
  if (error) return error
  if (typeof body?.script !== 'string') return out(400, { error: 'bad_request' })
  const script = cleanScript(body.script)
  const max = scriptMax(production.kind) // 15 000 pour la vidéo faceless (« Images + voix off » de 10 min) et le conte animé, 6 000 sinon
  if (scriptLength(script) > max) return out(400, { error: 'script_too_long', max })
  const row = await saveScript(db, ctx.uid, production.id, epId, script)
  return out(200, { episode: viewOf(row, { ep, hash: await currentHash(row, ep) }) })
}

/**
 * Durée du clip pour lequel l'IA écrit (modèle demandé, ou celui par défaut) et le moteur : { parts, engine } ; { error } si
 * la durée n'est pas autorisée. Podcast : une partie par séquence. Vidéo faceless ou conte animé « Images + voix off » (`stills`, seul ou `stills:<voix>`) : une partie par minute.
 */
export function scriptParts(production, modelId) {
  const seconds = episodeSeconds(production.kind, production.data, modelId)
  if (isNarrated(production.kind) && isStills(modelId)) {
    if (!allowedSeconds(production.kind, seconds, STILLS_ENGINE.id)) return { error: out(400, { error: 'duration_not_allowed', allowed: stillsSecondsFor(production.kind) }) }
    return { parts: Array.from({ length: seconds / STILLS_PART_SECS }, () => STILLS_PART_SECS), engine: STILLS_ENGINE.id }
  }
  const n = sequencesOf(production.kind, production.data)
  return { parts: Array.from({ length: n }, () => seconds / n), engine: 'clips' }
}

/**
 * Le script écrit par l'IA, enregistré : la réponse de la route. `title` : le titre proposé avec lui,
 * rendu tel quel s'il y en a un ; il n'est pas écrit dans la production (le site le met dans sa saison, voir le README).
 */
export async function savedScript(ctx, db, production, epId, script, title = '') {
  const ep = findEp(production, epId)
  const row = await saveScript(db, ctx.uid, production.id, epId, script)
  return { episode: viewOf(row, { ep, hash: await currentHash(row, ep) }), script, ...(title ? { title } : {}) }
}

/** Demande envoyée telle quelle (askedPrompt), réglages compris : le refus si elle dépasse ce que ce modèle accepte, sinon null. */
export function directTooLong(production, ep, epNumber, modelId, files) {
  const model = findEpisodeModel(modelId)
  if (!model) return null
  const { length } = clipPrompt({ production, ep, epNumber, index: 0, count: 1, secs: 0, text: askedText(ep), files })
  return length > promptLimit(model) ? out(400, { error: 'script_too_long', part: 0, count: 1, max: promptLimit(model) }) : null
}

// Ce qui porte une image dans une série ou un podcast : les listes de la production citées par `ref`.
const IMAGE_LISTS = { drama: ['cast', 'sets'], podcast: ['hosts'] }
/**
 * Fichiers envoyés avec un lancement (`files` : [{ kind: 'image'|'audio', url }], déposés chez fal par le site, comme les références
 * d'une génération ordinaire) : { files } ou { error }. Au plus ce que le modèle prend (fileCaps). Vidéo faceless et animation : photos et
 * sons joints. Pub : les photos du produit. Série courte et podcast : les images de ses personnages et décors, ou de ses animateurs, chacune avec `ref` (« cast:<id> »,
 * « sets:<id> » ou « hosts:<id> », un élément de la production, une seule fois).
 */
export function launchFiles(production, modelId, given) {
  if (given == null || (Array.isArray(given) && !given.length)) return { files: [] }
  const lists = IMAGE_LISTS[production.kind]
  if (!lists && !isDirect(production.kind)) return { error: out(400, { error: 'references_unsupported' }) }
  if (!Array.isArray(given) || given.length > EPISODE_FILES_MAX) return { error: out(400, { error: 'too_many_references', max: EPISODE_FILES_MAX }) }
  if (given.some((f) => !['image', 'audio'].includes(f?.kind) || typeof f.url !== 'string' || f.url.length > 500 || !FAL_FILE.test(f.url))) return { error: out(400, { error: 'invalid_references' }) }
  if (lists) {
    const known = new Set(lists.flatMap((list) => production.data[list].map((it) => `${list}:${it.id}`)))
    if (given.some((f) => f.kind !== 'image' || !known.delete(f.ref))) return { error: out(400, { error: 'invalid_references' }) }
  }
  const files = given.map(({ kind, url, ref }) => (lists ? { kind, url, ref } : { kind, url }))
  const caps = fileCaps(modelId, episodeSeconds(production.kind, production.data, modelId), production.kind)
  const count = (kind) => files.filter((f) => f.kind === kind).length
  if (count('image') > caps.images || count('audio') > caps.audios) return { error: out(400, { error: caps.images + caps.audios ? 'too_many_references' : 'references_unsupported' }) }
  return { files }
}

/**
 * Ce que montrait l'écran quand la vidéo a été demandée : réglages de la production (format, style, voix, déroulé…) et description. Le
 * script met une à deux minutes à s'écrire ; ce qui change pendant ce temps (la durée choisie pour une autre vidéo, par exemple) ne
 * change ni le prix ni la vidéo demandés.
 */
export const askedFor = (production, ep) => ({ data: { ...production.data, season: undefined }, summary: ep.summary })
/**
 * Lancement qui suit l'écriture du script (« Générer la vidéo » en un clic, voir writes.js) : la même demande que
 * `POST /productions/:id/episodes/:ep`, faite par le compte lui-même. `title` : le titre proposé avec le script, repris pour une vidéo
 * qui n'en a pas (prompts, empreinte) : le site le pose ensuite dans la saison sans que la vidéo paraisse périmée. Rend un résumé à
 * garder avec l'écriture : { ok: true, cost, mode, balance } ou { ok: false, status, error, … }.
 */
export async function launchWritten(ctx, db, production, epId, { asked = null, ...body }, title = '') {
  const season = production.data.season.map((e) => (e.id !== epId ? e
    : { ...e, ...(asked ? { summary: asked.summary } : {}), ...(title && !e.title.trim() ? { title } : {}) }))
  const { status, body: { episode, ...rest } } = await generateEpisode(ctx, db, { ...production, data: { ...production.data, ...asked?.data, season } }, epId, body)
  return status < 300 ? { ok: true, cost: rest.cost ?? null, mode: rest.mode ?? 'fresh', balance: rest.balance ?? null } : { ...rest, ok: false, status, error: rest.error ?? 'provider' }
}
/** Le son demandé pour un clip déjà lancé, lu dans les réglages gardés avec sa génération ; null si on ne le sait pas. */
function soundOf(job) {
  try {
    const { sound } = JSON.parse(job?.params ?? 'null') ?? {}
    return typeof sound === 'boolean' ? sound : null
  } catch {
    return null
  }
}
/** Une exécution de cet épisode est-elle en cours ? */
export const isRunningRow = (row) => Boolean(row) && ACTIVE.includes(row.status)

/**
 * POST /productions/:id/episodes/:ep { requestId, model, resolution, expectedCost, fresh?, files? } : lance (ou reprend) la génération de
 * l'épisode. `files` : voir launchFiles. Contrôles, devis, prise de l'épisode, tentatives écrites, réservation tout ou rien de tous les clips, envoi de tous les
 * clips. `redo` : le rang d'une séquence à refaire dans un podcast prêt, avec le modèle, la qualité et la durée de sa vidéo (voir redoing).
 * Rend { status, body } (voir le README pour les codes).
 */
export async function generateEpisode(ctx, db, production, epId, body) {
  const env = ctx.env
  const { ep, error } = episodeOf(production, epId)
  if (error) return error
  const requestId = body?.requestId
  if (typeof requestId !== 'string' || !REQUEST_KEY.test(requestId)) return out(400, { error: 'invalid_request_id' })
  const row = await getEpisode(db, ctx.uid, production.id, epId)
  const show = async (r, st) => viewOf(r, { parts: production.kind === 'podcast' && r.status === 'ready' ? (await readySequences(db, ctx.uid, production.id, epId)).get(epId) : null, st: st ?? (r.run_id && r.status !== 'ready' && r.status !== 'idle' ? await runState(ctx, db, r, { clips: askedClips(production, r) }) : null), ep, hash: await currentHash(r, ep) })
  const replay = async (r) => out(ACTIVE.includes(r.status) ? 202 : 200, { episode: await show(r), balance: (await ctx.acct('/balance')).balance, replay: true })
  // Même demande (double clic, nouvel essai après une coupure) : l'exécution qu'elle a lancée, sans rien relancer ni débiter.
  if (row?.request_id === requestId) return replay(row)
  if (row && ACTIVE.includes(row.status)) return out(409, { error: 'running', episode: await show(row) })
  // Vidéo faceless ou conte animé « Images + voix off » : son propre moteur (stills.js), mêmes règles de demande, de reprise et de réservation.
  if (isNarrated(production.kind) && isStills(body?.model)) return generateStills(ctx, db, production, ep, row, body, { requestId, show, replay })

  // Nombre de clips de l'exécution que porte la ligne, pour la reprendre ou en refaire un.
  const had = row?.run_id && !isStills(row.model) ? clipCount(await partsOf(db, row)) : undefined
  const redo = body.redo ?? null
  if (redo != null) {
    if (production.kind !== 'podcast' || !Number.isInteger(redo) || redo < 0) return out(400, { error: 'bad_request' })
    if (row?.status !== 'ready' || !row.video_job_id || !(had > 1) || redo >= had) return out(409, { error: 'run_mismatch', ...(row ? { episode: await show(row) } : {}) })
    // Les réglages de la vidéo prête, même si ceux du podcast ont changé depuis.
    const format = { ...production.data.format, ratio: row.ratio, seconds: row.seconds / had, sequences: had }
    production = { ...production, data: { ...production.data, format } }
    body = { ...body, model: row.model, resolution: row.resolution, fresh: false }
  }

  const model = episodeModelsFor(production.kind).find((m) => m.id === (body.model ?? EPISODE_DEFAULT_MODEL))
  if (!model) return out(400, { error: 'unknown_model' })
  if (!providerReady(env, model)) return out(503, { error: 'provider_unavailable' })
  const resolution = body.resolution ?? defaultResolution(production.kind, model)
  if (!model.caps.resolutions.includes(resolution)) return out(400, { error: 'unsupported_resolution', resolutions: model.caps.resolutions })
  const ratio = production.data.format.ratio
  if (!model.caps.ratios.includes(ratio)) return out(400, { error: 'unsupported_ratio' })
  const { seconds, clips } = redo == null ? lengthOf(env, production.kind, production.data, model.id) : { seconds: row.seconds, clips: had }
  // La vidéo finale n'est prête qu'une fois copiée dans R2, et les fusions lisent les clips dans R2 : sans bucket, rien n'est lancé.
  if (!env.FILES) return out(503, { error: 'storage_unavailable' })
  const plan = episodePlan({ modelId: model.id, resolution, seconds, clips })
  if (!plan.ok) return out(400, { error: plan.error })
  const limits = episodeLimits(env)
  if (plan.parts.length > limits.parts) return out(400, { error: 'too_many_parts', max: limits.parts })
  if (redo == null && plan.cost > limits.cost) return out(400, { error: 'too_expensive', max: limits.cost, cost: plan.cost })

  const script = row?.script ?? ''
  if (!script.trim()) return out(400, { error: 'empty_script' })
  // Un seul clip dont le texte est la demande : rien n'y est découpé ni retiré (« Partie 1 : » compris).
  const texts = plan.parts.length === 1 && isDirectText(production, ep, script) ? [cleanScript(script).trim()] : splitScript(script, plan.parts.map((p) => p.secs))
  if (!texts) return out(400, { error: 'script_too_short', parts: plan.parts.length })
  const { files, error: badFiles } = launchFiles(production, model.id, body.files)
  if (badFiles) return badFiles
  const n = epNumber(production, epId)
  // Le son : celui choisi pour la série (`format.sound`) ; toujours là pour un modèle qui ne sait pas s'en passer.
  const native = model.caps.audio === 'always'
  let sound = native || production.data.format.sound !== false
  const english = englishPairs(body.english, BRIEF_CHARS) // la demande améliorée, en anglais pour le modèle (un seul clip, voir askedPrompt)
  const write = (pairs) => texts.map((text, index) => clipPrompt({ production, ep, epNumber: n, index, count: texts.length, secs: plan.parts[index].secs, text, files, sound, english: pairs }))
  let prompts = write()
  const over = prompts.findIndex((p) => p.length > promptLimit(model))
  if (over >= 0) return out(400, { error: 'script_too_long', part: over, count: texts.length, max: promptLimit(model) })
  if (isBlocked([...prompts, ...write(english)].join('\n'))) return out(422, { error: 'moderation' })

  // Reprise (après un échec, mêmes réglages) ou nouvelle exécution (`fresh`, ou première fois).
  const same = row.run_id && row.model === model.id && row.resolution === resolution && row.ratio === ratio && row.seconds === seconds && (had == null || had === plan.parts.length)
  let mode = 'fresh'
  if (redo != null) mode = 'redo'
  else if (body.fresh !== true) {
    if (row.status === 'ready') return out(409, { error: 'already_ready', episode: await show(row) })
    if (row.status === 'failed' && row.run_id) {
      if (!same) return out(409, { error: 'run_mismatch', episode: await show(row) })
      mode = 'resume'
    }
  }
  const st = mode === 'fresh' ? null : await runState(ctx, db, row, { files: true, clips: plan.parts.length })
  if (mode === 'redo') {
    // Les autres séquences sont recollées telles quelles : toutes doivent encore être là, dans R2 (l'adresse du fournisseur ne dure pas).
    if (st.clips.some((c) => c.index !== redo && !(c.status === 'done' && output(c.job)?.stored))) return out(409, { error: 'parts_missing', episode: await show(row) })
    st.clips[redo].status = 'todo'
  }
  // Clip refusé par le modèle pour son contenu : la même partie du script serait refusée de nouveau. Rien n'est débité tant qu'elle
  // n'a pas été modifiée (le site pointe la partie).
  if (st?.refused.length) return out(422, { error: 'part_refused', part: st.refused[0], parts: st.refused, count: plan.parts.length })
  const left = st ? leftToDo(st) : { clips: plan.parts.map((_, i) => i), holdSlots: plan.merges.map((_, k) => k) }
  // Reprise : le son des clips gardés, même si le réglage, commun à la série, a changé depuis ; jamais une vidéo à moitié muette. Tous les
  // clips à refaire : le réglage du moment.
  const was = st ? soundOf(st.clips.find((c) => !left.clips.includes(c.index))?.job) : null
  if (was != null && !native && was !== sound) { sound = was; prompts = write() }
  // Clips à lancer, préparés comme une génération ordinaire (prix serveur, contrôles), sans effet tant qu'ils ne sont pas réservés.
  const runId = mode === 'fresh' ? crypto.randomUUID() : row.run_id
  const todo = []
  const translated = write(english) // ce que reçoit le modèle ; l'historique garde `prompts`, le texte de l'utilisateur
  for (const i of left.clips) {
    const attempt = (st?.clips[i].attempts ?? 0) + 1
    const key = `ep.${runId}.p${i}.a${attempt}`
    if (!REQUEST_KEY.test(key)) throw new Error(`clé de demande interne non conforme : ${key}`)
    const secs = plan.parts[i].secs
    const req = { kind: 'video', modelId: model.id, plans: [{ text: prompts[i], dur: secs }], secs, resolution, ratio, sound, ...(files.length ? { references: files.map(({ kind, url }) => ({ kind, url })) } : {}), requestId: key, production: { id: production.id, ep: epId, part: i } }
    const prepared = await prepareJob(ctx, req)
    if (prepared.error) return prepared.error.body.error === 'too_expensive' ? out(400, { error: 'clip_too_expensive', max: prepared.error.body.max }) : prepared.error
    if (translated[i] !== prompts[i] && translated[i].length <= promptLimit(model)) prepared.sent = { ...prepared.sent, plans: [{ ...prepared.sent.plans[0], text: translated[i] }] }
    todo.push({ i, attempt, key, secs, prepared })
  }
  const remaining = round(todo.reduce((s, t) => s + t.prepared.price.cost, 0) + left.holdSlots.length * mergeCost())
  if (typeof body.expectedCost !== 'number' || Math.abs(body.expectedCost - remaining) > 0.05) return out(409, { error: 'price_changed', cost: remaining, mode })
  // L'exécution précédente est arrêtée (échec ou prête) : ses fusions réservées et jamais lancées sont rendues avant la nouvelle réservation.
  if (row.run_id) await releaseHolds(ctx, row)

  // Empreinte de ce qui est lancé (voir launchHash). Reprise : décidée sur les clips gardés (terminés ou en cours), voir resumeHash et showResumeHash. Tous faits de la partie
  // actuelle du script (empreinte de leur tentative), titre et résumé inchangés : à jour ; sinon la vidéo mêle deux versions (`stale`).
  const kept = st
    ? await Promise.all(st.clips.filter((c) => !left.clips.includes(c.index)).map(async (c) => Boolean(c.row?.text_hash) && c.row.text_hash === (await textHash(texts[c.index]))))
    : null
  const hashed = kept ? await (isDirect(production.kind) ? resumeHash(production.kind, ep, script, row, kept, left.clips.length) : showResumeHash(ep, script, { ...row, source_hash: hashOf(row.source_hash) }, kept, left.clips.length)) : await launchHash(production.kind, ep, script)
  const hash = mode === 'redo' ? `${hashed}${REDO}${row.source_hash ?? ''}` : hashed
  const started = await startRun(db, row, { run: runId, request: requestId, model: model.id, resolution, ratio, seconds, hash, keep: mode !== 'fresh' })
  if (!started) {
    const now = await getEpisode(db, ctx.uid, production.id, epId)
    if (!now) return out(404, { error: 'not_found' })
    if (now.request_id === requestId) return replay(now)
    return out(409, { error: 'running', episode: await show(now) })
  }
  // Fusions réservées par cette demande : celles qui partiront sous la reprise et celles encore en cours (voir leftToDo), marquées de
  // l'épisode et de l'heure de la prise (la demande la plus récente de l'épisode, voir `/job/hold-release`).
  const holds = left.holdSlots.map((k) => ({ key: holdKey(runId, `m${k}`, requestId), amount: mergeCost(), run: runId, request: requestId, episode: holdEpisode(started), since: started.updated_at }))
  // Tentatives écrites avant la réservation, avec l'identifiant de leur génération. La dernière d'abord : dès la première écrite, on
  // sait en combien de clips est la vidéo (clipCount).
  const items = []
  for (const t of [...todo].reverse()) {
    const jobId = crypto.randomUUID()
    if (!(await insertPart(db, started, { run: runId, slot: `p${t.i}`, attempt: t.attempt, jobId, secs: t.secs, cost: t.prepared.price.cost, textHash: await textHash(texts[t.i]) }))) {
      await dropParts(db, started, runId, items.map((it) => it.job.id))
      await restoreRun(db, row, runId, requestId)
      return out(409, { error: 'running' })
    }
    const job = draftOf(ctx, t.prepared, { id: jobId, episode: { production: production.id, ep: epId, run: runId, slot: `p${t.i}` } })
    items.unshift({ key: t.key, job, prepared: t.prepared })
  }
  if (items.length || holds.length) {
    // Clips et fusions réservés ensemble, tout ou rien (les fusions prendront leur réservation à leur lancement).
    const r = await ctx.acct('/job/reserve-many', { items: items.map(({ key, job }) => ({ key, job })), holds, max: limits.parts, need: remaining })
    if (!r.ok) {
      // Refusée avant tout débit (solde, places d'épisode, compte bloqué) : l'épisode redevient ce qu'il était, la même demande peut être rejouée.
      await dropParts(db, started, runId, items.map((it) => it.job.id))
      await restoreRun(db, row, runId, requestId)
      const { ok, ...rest } = r
      return out(r.error === 'account_blocked' ? 403 : r.error === 'too_many_active' ? 429 : r.error === 'insufficient' ? 402 : 400, rest)
    }
    if (!r.existing && items.length) {
      // Envoi de tous les clips dans cette requête (confié au runtime : il va au bout même si le client coupe). Un envoi refusé est
      // remboursé par submitJob ; un envoi interrompu, par le réveil du compte (SUBMIT_DEADLINE).
      await settled(ctx, Promise.all(items.map((it) => submitJob(ctx, it.prepared, it.job, r.balance).catch((e) => console.error('épisode : envoi du clip', e.message)))))
    }
  }
  // (Rien à payer : tout est encore utilisable, l'exécution reprend telle quelle.) Le solde est lu après l'avancement : un clip refusé
  // à l'envoi met l'épisode en échec, et ses fusions réservées sont alors déjà rendues.
  const cur = (await getEpisode(db, ctx.uid, production.id, epId)) ?? started
  const now = await advanceEpisode(ctx, db, cur, { production, own: cur.request_id === requestId })
  return out(202, { episode: await show(now), balance: (await ctx.acct('/balance')).balance, cost: remaining, mode })
}
