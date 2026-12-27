import { IMAGE_MODELS, MAX_REFS, VIDEO_MODELS, findModel } from '@studio/catalog'
import { findEditModel } from '@studio/catalog/edit-models'
import { findWorkflow } from '@studio/catalog/workflows'
import { BRIEF_CHARS, ENHANCE_CHARS, REFS_CHARS } from '@studio/catalog/text'
import { DRAMA_WRITTEN, PODCAST_WRITTEN } from './season.js'

/**
 * « Améliorer » : réécrit l'instruction d'une génération (vidéo ou image) pour le modèle choisi, ou écrit le script d'une voix off
 * à partir d'une idée (`kind: 'voice'`), précise un texte d'un modèle de la page Modèles (`kind: 'template'`) ou une retouche
 * d'image (`kind: 'edit'`, outils image), précise la demande d'une vidéo faceless ou d'une animation dont le script reste à écrire (`kind: 'brief'`), découpe une idée en plans pour un modèle vidéo multi-plans (`kind: 'shots'`, mode Auto),
 * ou lit un scénario pour proposer les images de référence à créer (`kind: 'refs'`, modèles à références), par un modèle de texte chez fal
 * (point d'accès `openrouter/router`, modèle réglable par ENHANCE_MODEL). Gratuit, avec un quota par jour et par compte.
 * Les références « @mot » de l'utilisateur doivent survivre telles quelles : sans elles, la génération perdrait ses images.
 */
export const ENHANCE_ENDPOINT = 'openrouter/router'
export const ENHANCE_MODEL = 'google/gemini-3.5-flash-lite'
// Ce modèle refuse un appel sans réflexion (« Reasoning is mandatory for this endpoint and cannot be disabled »). Ce qu'il réfléchit compte
// dans `max_tokens` : la marge évite de couper sa réponse, et n'est facturée que si elle sert.
const REASONING_TOKENS = 1000
/** L'entrée envoyée au modèle de texte, pour tous les appels à ENHANCE_ENDPOINT. */
export const textInput = (input) => ({ ...input, reasoning: true, ...(input.max_tokens ? { max_tokens: input.max_tokens + REASONING_TOKENS } : {}) })
export const MIN_CHARS = ENHANCE_CHARS.min // partagés avec l'application, qui éteint l'étincelle hors de ces limites
export const MAX_CHARS = ENHANCE_CHARS.max

// Une pièce jointe numérotée (« @Image 6 », écran Cinéma et Générateur de vidéos) est une seule référence, numéro compris : sans
// l'espace, « @Image 6 » se lirait « @Image » et une réécriture qui perd le numéro passerait sans rien signaler.
const TOKEN = /@(?:(?:Image|Vidéo|Audio) \d+(?!\d)|[\p{L}\p{N}_-]+)/gu
// Podcast et série : les personnes et les lieux se citent par leur nom, espaces compris (« @Karim 01 »). `names` : voir citedNames.
const named = (names) => new RegExp(`@(?:${names.map(escape).join('|')})(?![\\p{L}\\p{N}_])|${TOKEN.source}`, 'gu')
export const tokensOf = (text, names = []) => [...new Set(text.match(names.length ? named(names) : TOKEN) ?? [])]
/** Les noms de `list` (déclarés par l'application) que `text` cite, le plus long d'abord : « @Karim 01 » n'est pas « @Karim ». */
export function citedNames(text, list) {
  const names = cleanExisting(list).sort((a, b) => b.length - a.length)
  const cited = tokensOf(text, names)
  return names.filter((n) => cited.includes(`@${n}`))
}

/** Ce que l'on sait du modèle visé, en une ligne pour le modèle de texte. */
function modelLine(kind, modelId) {
  if (kind === 'image') {
    const m = IMAGE_MODELS.find((x) => x.id === modelId)
    return `Image fixe${m ? `, modèle ${m.name}` : ''}.`
  }
  if (kind === 'edit') {
    const m = findEditModel(modelId)
    return `Retouche d'une image existante${m ? `, modèle ${m.name}` : ''}.`
  }
  const m = modelId && findModel(VIDEO_MODELS, modelId)
  if (!m) return 'Vidéo courte.'
  const d = m.caps?.duration
  const max = d?.max ?? (d?.values ? Math.max(...d.values) : null)
  const sound = m.caps?.audio && m.caps.audio !== 'none' ? ', avec le son (décrire aussi les sons et les voix)' : ''
  return `Vidéo, modèle ${m.name}${max ? `, ${max} s au plus par plan` : ''}${sound}.`
}

const SYSTEM = `Tu réécris l'instruction d'un utilisateur pour un modèle de génération d'images ou de vidéos.
Règles :
- Garde la langue de l'utilisateur (français par défaut) et son idée : ne change ni le sujet, ni l'action, ni le lieu.
- Précise ce qui manque : sujet, décor, lumière, cadrage, mouvement de caméra (vidéo), ambiance, style.
- Recopie à l'identique chaque mot commençant par @ (ce sont des références à des fichiers), numéro compris (« @Image 1 »).
- Une seule instruction, 40 à 90 mots, en texte continu : pas de titre, pas de liste, pas de guillemets, pas de commentaire.
- Décris uniquement ce qui doit être vu ou entendu.`

// Voix off : un texte prêt à être lu, d'environ 20 à 30 secondes (le rythme d'une voix off est d'environ 2,5 mots par seconde).
const SYSTEM_VOICE = `Tu écris le texte d'une voix off publicitaire ou explicative à partir de l'idée d'un utilisateur.
Règles :
- Écris dans la langue demandée ; sinon dans celle de l'utilisateur (français par défaut).
- Garde son idée et ses informations exactes (produit, offre, prix, lieu, contact) ; n'invente ni prix, ni adresse, ni numéro.
- Un texte parlé, naturel et chaleureux : phrases courtes, une accroche au début, un appel à l'action à la fin s'il y a une offre.
- 50 à 80 mots, en texte continu : pas de titre, pas de liste, pas de guillemets, pas d'indication de ton ou de musique entre crochets, pas d'emoji.
- Écris uniquement ce que la voix doit dire.`
const LANG_NAMES = { fr: 'français', en: 'anglais', es: 'espagnol', pt: 'portugais', de: 'allemand', ar: 'arabe' }

// Modèles (workflows) : chaque texte a son rôle (une météo, un sujet, une idée de logo) ; la réponse garde la forme de son exemple.
const SYSTEM_TEMPLATE = `Tu précises le texte qu'un utilisateur a saisi dans un champ d'un modèle de génération (image ou vidéo).
Règles :
- Garde la langue de l'utilisateur (français par défaut), son idée et le rôle du champ : ne réponds qu'à ce que le champ demande.
- Ajoute des détails visuels utiles (matières, couleurs, lumière, ambiance), sans changer le sujet.
- Respecte la longueur demandée : une expression courte reste une expression courte.
- Recopie à l'identique chaque mot commençant par @.
- Texte continu : pas de titre, pas de liste, pas de guillemets, pas de commentaire.`

// Traduction : ce qui s'entend ou se lit dans l'image reste dans la langue de l'utilisateur, avec ou sans guillemets.
const ENGLISH_RULES = `La traduction est fidèle et naturelle, sans rien ajouter ni retirer. Elle garde tels quels, sans les traduire :
- les mots commençant par @, les noms propres et les marques ;
- les mots exacts que quelqu'un dit ou chante, et ceux à montrer à l'image, entre « et », même si l'utilisateur n'a pas mis de guillemets.
Si quelqu'un parle ou chante, ou si une voix est entendue, elle précise la langue parlée, celle de l'utilisateur (speaking in French, pour le français). Cette précision n'est écrite que dans la traduction, jamais dans ta réponse d'origine.`

// Découpage en plans (Kling 3.0) : une réponse JSON, une instruction et une durée par plan, dans la durée totale du modèle.
const SYSTEM_SHOTS = `Tu découpes l'idée d'un utilisateur en plans successifs pour un modèle de génération vidéo multi-plans.
Règles :
- Garde la langue de l'utilisateur (français par défaut) et son idée : même sujet, mêmes personnages, même lieu, une histoire qui se suit.
- 2 à 4 plans. Chaque plan : une instruction autonome de 25 à 60 mots (sujet, action, cadrage, mouvement de caméra, lumière, sons) et une durée en secondes.
- Recopie à l'identique chaque mot commençant par @ (des références à des fichiers), numéro compris (« @Image 1 »), dans les plans où ils apparaissent.
- Garde mot pour mot, entre « et », ce que l'utilisateur fait dire ou montrer à l'image.
- "english" : pour chaque plan, la traduction anglaise de "text". ${ENGLISH_RULES}
- Réponds uniquement par un tableau JSON, sans texte autour : [{"text": "…", "english": "…", "dur": 5}, …]`

/**
 * Version anglaise : les textes qui partent tels quels à un modèle d'image ou de vidéo reviennent aussi en anglais (voir english.js).
 * Une voix off, la demande d'un script ou d'un épisode n'en ont pas : l'anglais s'entendrait, ou serait relu par une autre IA.
 */
const clipSecs = (s) => (Number.isInteger(s) && s > 0 && s < 60 ? s : null)
export const wantsEnglish = ({ kind, show, seconds }) => (kind === 'brief' ? !showOf(show) && clipSecs(seconds) != null : ['video', 'image', 'edit', 'template', 'shots'].includes(kind ?? 'video'))
const ENGLISH_FORMAT = `
- S'il écrit ce que quelqu'un dit ou chante, ou un texte à montrer à l'image, garde ces mots exacts, entre « et ». C'est la seule exception à « pas de guillemets ».

Réponds deux fois, d'abord dans la langue de l'utilisateur, puis en anglais, avec cette ligne entre les deux et rien d'autre :
<ta réponse, selon les règles ci-dessus>
===ENGLISH===
<sa traduction anglaise>

${ENGLISH_RULES}`
// La ligne de séparation, telle que demandée (où qu'elle tombe) ou à peu près (« **English:** » seul sur sa ligne), numérotée ou non.
const ENGLISH_LINE = /(?:^[ \t]*\d[.)][ \t]*)?={2,}[ \t]*(?:english|anglais)[ \t]*={2,}|^[ \t]*(?:\d[.)])?[ \t=*#_-]*(?:english|anglais)[ \t=*#_:-]*$/im

const ofVideo = (t) => t.replace(/@Video (\d)/g, '@Vidéo $1') // citation traduite par erreur
/** Réponse à deux langues : { text, english } bruts ; `english` null si le modèle ne l'a pas donné, ou si sa réponse a été coupée (`partial`). */
export function splitEnglish(output, partial = false) {
  const raw = String(output ?? '')
  const m = ENGLISH_LINE.exec(raw)
  if (!m) return { text: raw, english: null }
  const english = ofVideo(raw.slice(m.index + m[0].length).trim().replace(/^[23][.)]\s+/, ''))
  return { text: raw.slice(0, m.index).trim().replace(/^1[.)]\s+/, ''), english: partial || !english ? null : english }
}

// Texte gardé en entier par le nettoyage (références oubliées rajoutées à la fin, rien de coupé).
const whole = (raw, kept, max) => { const t = cleanOutput(raw, PREFIX.test(kept ?? '') ? 'Texte :' : '', max); return Boolean(t && kept) && raw.trim().length <= max && kept.startsWith(t) }
/**
 * La version anglaise nettoyée de `raw` devenu `shown` à l'écran, ou null si l'un des deux a été coupé : le modèle recevrait une traduction
 * incomplète, ou un passage que l'utilisateur ne voit pas.
 */
export function cleanEnglish(english, raw, shown, max = MAX_CHARS) {
  if (typeof english !== 'string' || !whole(raw, shown, max)) return null
  const en = cleanOutput(english, shown, max)
  return whole(english, en, max) ? en : null
}
// La langue parlée se précise dans la traduction seulement ; la même expression entre guillemets est dite ou montrée à l'image, elle reste.
const unspoken = (t) => t.replace(/«[^»]*»|“[^”]*”|"[^"]*"|,?\s*\bspeaking in French\b/gi, (m) => (/^[«“"]/.test(m) ? m : ''))

export const MAX_SHOTS = 4
export const SHOT_DURS = [2, 3, 5, 8, 10] // les durées d'un plan proposées par l'éditeur (DURATIONS de apps/web/src/lib/useGenSettings.js)

/** Le modèle vidéo multi-plans visé par un découpage, ou null. */
export function shotModel(modelId) {
  const m = modelId && findModel(VIDEO_MODELS, modelId)
  return m?.caps?.multiShot ? m : null
}

/**
 * Plans tirés de la réponse : le tableau JSON (même entouré de texte ou de ```), au plus MAX_SHOTS plans non vides, chaque durée
 * ramenée à SHOT_DURS, puis raccourcie (la plus longue d'abord) jusqu'à tenir dans la durée maximale du modèle. Les références « @mot »
 * absentes de tous les plans sont rajoutées au premier. Rend null si la réponse ne donne pas au moins 2 plans.
 */
export function parseShots(output, original, model) {
  const raw = String(output ?? '')
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end < start) return null
  let list
  try { list = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!Array.isArray(list)) return null
  const snap = (d) => SHOT_DURS.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a))
  const own = (t) => t.replace(/^\s*(?:plan|shot)\s*\d+\s*[:.–—-]\s*/i, '') // « Plan 1 : » : l'éditeur numérote déjà les plans
  let plans = list
    .map((p) => {
      const raw = typeof p?.text === 'string' ? unspoken(own(p.text)) : ''
      const text = cleanOutput(raw, '')
      const english = typeof p?.english === 'string' ? cleanEnglish(own(ofVideo(p.english)), raw, text) : null
      return { text, dur: snap(Number(p?.dur) || 5), ...(english ? { english } : {}) }
    })
    .filter((p) => p.text)
    .slice(0, MAX_SHOTS)
  const max = model.caps.duration.max
  for (;;) {
    const total = plans.reduce((n, p) => n + p.dur, 0)
    if (total <= max) break
    const longest = plans.reduce((a, p) => (p.dur > a.dur ? p : a))
    if (longest.dur === SHOT_DURS[0]) plans = plans.slice(0, -1) // tous au plus court : un plan de moins
    else longest.dur = SHOT_DURS[SHOT_DURS.indexOf(longest.dur) - 1]
  }
  if (plans.length < 2) return null
  const kept = new Set(plans.flatMap((p) => tokensOf(p.text)))
  const missing = tokensOf(original).filter((t) => !kept.has(t))
  if (missing.length) {
    const { english, ...first } = plans[0]
    const text = cleanOutput(first.text, `${first.text} ${missing.join(' ')}`)
    const en = cleanEnglish(english, first.text, text)
    plans[0] = { ...first, text, ...(en ? { english: en } : {}) }
  }
  return plans
}

// Retouche (outils image : éditeur, photo produit, maquettes…) : l'instruction dit ce qui change dans une image fournie, pas une scène.
const SYSTEM_EDIT = `Tu précises l'instruction de retouche qu'un utilisateur donne à un modèle d'édition d'image, sur une image qu'il fournit.
Règles :
- Garde la langue de l'utilisateur (français par défaut) et son intention : ne change ni ce qu'il veut modifier, ni le sujet.
- Dis clairement ce qui change (décor, lumière, couleurs, matières, cadrage) et ce qui doit rester identique (le sujet, le produit, son texte et ses couleurs).
- Ne décris pas l'image d'origine que tu ne vois pas ; n'invente ni marque, ni texte à écrire.
- Recopie à l'identique chaque mot commençant par @, numéro compris (« @Image 1 »).
- Une seule instruction, 20 à 60 mots, en texte continu : pas de titre, pas de liste, pas de guillemets, pas de commentaire.`

// Vidéo faceless et animation (« Décris ta vidéo », « Décris ton épisode ») : une demande pour une vidéo entière, dont une autre IA tire ensuite le script (« Images + voix off ») ; ni plan, ni script.
const SYSTEM_BRIEF = `Tu précises la demande d'un utilisateur pour une vidéo racontée par une voix off, sans présentateur à l'écran. Une autre IA écrira le script à partir de ta réponse.
Règles :
- Garde la langue de l'utilisateur (français par défaut), son sujet, son intention et toutes ses informations exactes (noms, prix, dates, lieux, contacts).
- N'invente aucun fait, chiffre, date, prix, nom ni contact. Si un détail manque, reste général.
- Précise ce qui manque : l'angle, 2 à 4 points à raconter dans l'ordre, l'ambiance, ce qu'on doit voir à l'image, à qui la vidéo parle.
- Adapte le nombre de points à la durée indiquée.
- N'écris pas le script : pas de dialogue, pas de phrase à lire, pas de découpage en plans, pas de mouvement de caméra.
- 40 à 110 mots, en texte continu : pas de titre, pas de liste, pas de guillemets, pas de commentaire.`

// La même demande pour un seul clip animé : elle part telle quelle au modèle vidéo, sans script.
const SYSTEM_BRIEF_CLIP = `Tu réécris la demande d'un utilisateur pour une vidéo en une seule séquence. Ta réponse part telle quelle à un modèle qui génère les images et le son.
Règles :
- Garde la langue de l'utilisateur (français par défaut), son sujet, son intention et toutes ses informations exactes (noms, prix, dates, lieux, contacts).
- N'invente aucun fait, chiffre, date, prix, nom ni contact. Si un détail manque, reste général.
- Garde mot pour mot les répliques qu'il a écrites, entre guillemets, avec la personne qui les dit. S'il n'y en a pas, n'en ajoute pas.
- Précise ce qui manque : qui ou quoi, ce qui se passe du début à la fin, le lieu, la lumière, le cadrage, le mouvement de caméra, les sons.
- Une action simple, qui tient dans la durée indiquée.
- N'ajoute ni style visuel, ni narrateur, ni musique s'il n'en parle pas : ils se règlent à part.
- 40 à 110 mots, en texte continu : pas de titre, pas de liste, pas de commentaire.`

// La demande d'une pub produit : la même consigne, et le produit reste celui des photos, jamais décrit de travers.
const SYSTEM_BRIEF_PUB = SYSTEM_BRIEF_CLIP
  .replace('pour une vidéo en une seule séquence', 'pour la publicité vidéo d\'un produit, en une seule séquence')
  .replace('- Une action simple,', '- Le produit se voit bien, tôt puis à la fin. Ne décris ni sa forme, ni ses couleurs, ni son étiquette si l\'utilisateur ne les donne pas : ses photos sont jointes à part.\n- N\'ajoute ni prix, ni promesse, ni slogan, ni contact qu\'il n\'a pas écrits.\n- Une action simple,')

// La demande d'un épisode de podcast ou de série (`show`) : une ou deux phrases (`max`), sauf si l'utilisateur en a déjà écrit plus (longBrief).
const SHOWS = {
  podcast: { max: PODCAST_WRITTEN.summary, what: 'un épisode de podcast vidéo animé par deux personnes', add: "l'angle, une ou deux questions que les animateurs se posent, le ton" },
  drama: { max: DRAMA_WRITTEN.summary, what: 'un épisode de série courte joué par des acteurs', add: "ce qui se passe, où, le rebondissement, l'image sur laquelle ça finit" },
}
const showOf = (show) => (typeof show === 'string' && Object.hasOwn(SHOWS, show) ? SHOWS[show] : null)
const systemShow = ({ what, add, max }) => `Tu précises la demande d'un utilisateur pour ${what}. Une autre IA écrira le script à partir de ta réponse.
Règles :
- Garde la langue de l'utilisateur (français par défaut), son sujet, son intention et toutes ses informations exactes (noms, prix, dates, lieux).
- N'invente aucun fait, chiffre, date, prix, nom ni contact. Si un détail manque, reste général.
- Précise ce qui manque : ${add}.
- N'écris pas le script : pas de dialogue, pas de découpage en plans.
- Une ou deux phrases, ${max - 20} caractères au plus en tout, espaces comprises : pas de titre, pas de liste, pas de guillemets, pas de commentaire.`

// Une demande déjà plus longue que ce que la consigne fait écrire n'est jamais résumée : ces règles remplacent la longueur demandée et l'absence de plans.
const LONG_RULES = `

La demande est déjà détaillée. Ces règles passent avant les précédentes :
- Garde tout ce qu'elle contient, dans le même ordre : chaque scène, chaque plan, chaque durée, chaque réplique, chaque consigne. Ne résume rien, ne retire rien.
- Garde ses paragraphes et son découpage. Clarifie les phrases et ajoute seulement ce qui manque vraiment, en peu de mots.
- Ta réponse est au moins aussi longue que la demande, et fait ${BRIEF_CHARS} caractères au plus.`
// La consigne sans sa dernière règle (« 40 à 110 mots… », « Une ou deux phrases… »), qui ferait résumer.
const keepAll = (system) => system.slice(0, system.lastIndexOf('\n- ')) + LONG_RULES
/** Demande (`kind: 'brief'`) à garder en entier : au-delà de 600 caractères, ou de la longueur demandée pour un épisode de podcast ou de série. */
export const longBrief = (text, show) => typeof text === 'string' && text.length > (showOf(show)?.max ?? 600)
// Jetons pour réécrire `text` en entier : environ 3 caractères par jeton en français, avec une marge.
const longTokens = (text) => Math.min(2500, Math.ceil(text.length / 2.5) + 400)

// Références créées par l'IA : la liste de ce qui doit rester identique d'un plan à l'autre, avec la consigne de chaque image. `{room}` :
// le nombre de références au plus. Un seul texte (les modèles à références n'ont qu'un plan) : pas de numéros de plans.
export const SYSTEM_REFS = `Tu prépares les images de référence d'un film court généré par IA, à partir de son scénario.
Règles :
- Liste uniquement ce qui doit rester identique d'un plan à l'autre : personnages qui apparaissent, lieux, objets importants. Au plus {room} références, les plus importantes d'abord. Ignore ce qui est déjà joint.
- Personnages : toujours des personnes fictives. Si le scénario nomme une personne réelle ou célèbre (artiste, sportif, homme politique…), ne la propose pas : mets-la dans "skipped" avec "reason": "real_person".
- Consigne d'image ("prompt"), dans la langue de l'utilisateur, 40 à 120 mots, une seule image :
  personnage : en pied, de face, debout, bras le long du corps, fond gris neutre uni, lumière douce ; âge, morphologie, coiffure, vêtements, couleurs.
  lieu : le lieu vide, sans personne, plan large, au moment de la journée du scénario.
  objet : l'objet seul, centré, sur fond neutre.
- Jamais de texte, de lettres, de chiffres, de logo, de marque, de drapeau, d'insigne ni d'uniforme officiel dans l'image. Rien de sexuel, rien de violent.
- "look" : une ligne commune à toutes les images (époque, lumière, rendu), tirée du scénario.
- "describe" : une phrase dans la langue du scénario qui présente la référence pour le modèle vidéo et commence par [[ref]] (remplacé par le numéro de l'image), par exemple "[[ref]] : Awa, la vendeuse de beignets, 50 ans, pagne bleu."
- Réponds uniquement par un objet JSON, sans texte autour :
{"look": "…", "refs": [{"kind": "character|place|object", "name": "…", "role": "…", "prompt": "…", "describe": "…"}], "skipped": [{"name": "…", "reason": "real_person"}]}`

export const REFS_TIMEOUT = 60_000 // ms : un scénario de 25 000 caractères et 2 500 jetons en sortie dépassent parfois les 30 s d'un appel direct
export const REF_KINDS = ['character', 'place', 'object']
export const MAX_EXISTING = 20 // noms déjà joints envoyés au modèle de texte, 60 caractères chacun
export const MAX_SKIPPED = 10

/** Le modèle vidéo à références visé par une proposition (identifiant exact), ou null. */
export function refsModel(modelId) {
  const m = VIDEO_MODELS.find((x) => x.id === modelId)
  return m?.caps?.references ? m : null
}

const count = (v) => Math.min(50, Math.max(0, Math.trunc(Number(v)) || 0))
/** Pièces déjà jointes, déclarées par l'application : entiers de 0 à 50. */
export const refsHave = (have) => ({ images: count(have?.images), audios: count(have?.audios) })

/** Références à proposer au plus : MAX_REFS, et la place d'images qui reste au modèle. */
export const refsRoom = (model, have) => Math.max(0, Math.min(MAX_REFS, model.caps.references.images - have.images))

/** Une ligne : caractères de contrôle et invisibles retirés, espaces resserrés. */
const line = (v) => (typeof v === 'string' ? v.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim() : '')
/** Sans « @ » : un nom, un rôle ou une ligne citée ne doit viser aucune autre pièce jointe (« @Awa » devient « Awa »). */
const plain = (v) => v.replace(/@/g, ' ').replace(/\s+/g, ' ').trim()
/** Consigne d'image : les références « @mot » retirées en entier (une image n'a pas de références). */
const noRefs = (v) => plain(v.replace(TOKEN, ' ')).replace(/\s+([,.;])/g, '$1')
/** Numéros de pièces jointes, avec ou sans « @ » : Happy Wan lit « Image 1 » en clair comme une citation (`citeHappyWan`). */
const PIECE = /@?(?<![\p{L}\p{N}])(?:Image|Vidéo|Video|Audio) ?\d+(?!\d)/giu
/** Nom, rôle, phrase citée, ambiance : sans « @ » ni numéro de pièce jointe, qui viserait une autre pièce (« le fils de @Image 1 »). */
const said = (v) => plain(v.replace(PIECE, ' ')).replace(/\s+([,.;])/g, '$1')
/** Clé de comparaison d'un nom : sans casse, sans accents, apostrophes unifiées. */
const fold = (v) => String(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim()
const escape = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** `text` cite-t-il `name` en mots entiers (« Ali » ne se lit pas dans « réaliste ») ? */
const cites = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(fold(name))}(?![\\p{L}\\p{N}])`, 'u').test(fold(text))

/**
 * Noms des pièces déjà jointes (texte de l'utilisateur, envoyé au modèle de texte) : chaînes seulement, sans le préfixe « Référence · »
 * de nos images créées, sans « @ », 60 caractères au plus, sans doublon (casse et accents compris), MAX_EXISTING au plus.
 */
export function cleanExisting(list) {
  if (!Array.isArray(list)) return []
  const out = []
  const seen = new Set()
  for (const v of list) {
    const name = plain(line(v).replace(/^Référence\s*·\s*/iu, '')).slice(0, 60).trim()
    if (!name || seen.has(fold(name))) continue
    seen.add(fold(name))
    out.push(name)
    if (out.length === MAX_EXISTING) break
  }
  return out
}

/** Liste blanche de l'essai (`REFS_ALLOW`) : identifiants séparés par des virgules, « * » pour tous ; les administrateurs passent toujours. */
export function refsAllowed(allow, uid, admin = false) {
  if (admin) return true
  const list = String(allow ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  return list.includes('*') || (typeof uid === 'string' && list.includes(uid))
}

/**
 * Proposition tirée de la réponse : l'objet JSON (même entouré de texte ou de ```). Chaque référence : `kind` connu, `name` de 1 à 40
 * caractères, `role` de 80 au plus, `prompt` de 20 à 1200 sans « @mot », `describe` de 200 au plus avec [[ref]] (sinon construit) ;
 * ni « @ » ni numéro de pièce jointe (« Image 1 ») dans le nom, le rôle, `describe` et `look`.
 * Écartées : celles qui citent une personne de `skipped`, les noms en double et ceux de `existing` (casse et accents compris).
 * `look` qui cite une personne de `skipped` : vidé.
 * Au plus `room` (et MAX_REFS). Rend null si la réponse est coupée (`partial`) ou illisible ; rien trouvé n'est pas un échec.
 */
export function parseRefs(output, { room = MAX_REFS, existing = [], partial = false } = {}) {
  if (partial) return null
  const raw = String(output ?? '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let data
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const skipped = []
  for (const x of Array.isArray(data.skipped) ? data.skipped : []) {
    const name = plain(line(x?.name)).slice(0, 60).trim()
    if (!name || x?.reason !== 'real_person' || skipped.some((y) => fold(y.name) === fold(name))) continue
    skipped.push({ name, reason: 'real_person' })
    if (skipped.length === MAX_SKIPPED) break
  }
  const seen = new Set(existing.map(fold))
  const refs = []
  const max = Math.max(0, Math.min(MAX_REFS, room))
  for (const r of Array.isArray(data.refs) ? data.refs : []) {
    if (refs.length >= max) break
    if (!REF_KINDS.includes(r?.kind)) continue
    const name = said(line(r.name))
    if (!name || name.length > 40 || seen.has(fold(name))) continue
    const role = said(line(r.role)).slice(0, 80).trim()
    const prompt = noRefs(line(typeof r.prompt === 'string' ? cleanOutput(r.prompt, '') ?? '' : '')) // '' : les « @mots » du scénario ne reviennent pas
    if (prompt.length < 20 || prompt.length > 1200) continue
    const given = said(line(r.describe))
    const describe = given.includes('[[ref]]') && given.length <= 200 ? given : `[[ref]] : ${name}${role ? `, ${role.replace(/[.\s]+$/, '')}` : ''}.`.slice(0, 200)
    if (skipped.some((s) => cites(`${name}\n${prompt}\n${describe}`, s.name))) continue // « un chanteur qui ressemble à … »
    seen.add(fold(name))
    refs.push({ kind: r.kind, name, role, prompt, describe })
  }
  if (!refs.length && !skipped.length) return { refs: [], look: '', skipped: [] }
  let look = said(line(data.look))
  if (look.length > 200) look = look.slice(0, look.lastIndexOf(' ', 200) > 0 ? look.lastIndexOf(' ', 200) : 200).trim()
  if (skipped.some((s) => cites(look, s.name))) look = '' // l'ambiance part avec chaque image : jamais le nom d'une personne écartée
  return { refs, look, skipped }
}

/** Le champ texte d'un workflow que « Améliorer » peut préciser, ou null (inconnu, pas un texte, ou `enhance: false`). */
export function templateField(workflowId, key) {
  const f = findWorkflow(workflowId)?.inputs.find((x) => x.key === key)
  return f && f.type === 'text' && f.enhance !== false ? f : null
}

/**
 * Entrée du point d'accès fal : réécrire `text` (vidéo, image), en tirer un script de voix off (voice), des plans (shots) ou les
 * références à créer (refs : `room` places au plus, `existing` noms déjà joints), ou préciser le texte d'un modèle (template).
 */
export function enhanceInput(spec, model = ENHANCE_MODEL) {
  const input = baseInput(spec, model)
  // Les plans portent leur anglais dans leur JSON. Deux textes au lieu d'un : la place en sortie suit.
  if (!input || spec.kind === 'shots' || !wantsEnglish(spec)) return input
  return { ...input, system_prompt: input.system_prompt + ENGLISH_FORMAT, max_tokens: input.max_tokens * 2 + 100 }
}

function baseInput({ text, kind, modelId, language, workflowId, field, minutes, show, seconds, room, existing = [], cites, format }, model) {
  if (kind === 'refs') {
    const m = refsModel(modelId)
    if (!m) return null
    const n = Math.max(1, Math.min(MAX_REFS, room ?? m.caps.references.images))
    return {
      model,
      system_prompt: SYSTEM_REFS.replace('{room}', String(n)),
      prompt: `Modèle vidéo ${m.name}. Au plus ${n} références à proposer.\nDéjà jointes (à ignorer) : ${existing.length ? existing.join(', ') : 'aucune'}.\nScénario :\n${text}`,
      temperature: 0.4,
      max_tokens: 2500,
    }
  }
  if (kind === 'shots') {
    const m = shotModel(modelId)
    if (!m) return null
    const sound = m.caps.audio && m.caps.audio !== 'none' ? ', avec le son' : ''
    return {
      model,
      system_prompt: SYSTEM_SHOTS,
      prompt: `Modèle ${m.name}${sound}. Durées possibles d'un plan : ${SHOT_DURS.join(', ')} s ; ${m.caps.duration.max} s au plus en tout.\nIdée à découper :\n${text}`,
      temperature: 0.7,
      max_tokens: 1900,
    }
  }
  if (kind === 'template') {
    const w = findWorkflow(workflowId)
    const f = templateField(workflowId, field)
    if (!f) return null
    const short = (f.example ?? '').split(/\s+/).filter(Boolean).length <= 8
    const size = short ? 'une expression courte de 3 à 15 mots' : '1 à 3 phrases, 20 à 60 mots'
    return {
      model,
      system_prompt: SYSTEM_TEMPLATE,
      prompt: `Modèle « ${w.name} » : ${w.blurb}.\nChamp « ${f.label} »${f.example ? `, exemple : ${f.example}` : ''}.\nLongueur : ${size}.\nTexte à préciser :\n${text}`,
      temperature: 0.7,
      max_tokens: 300,
    }
  }
  if (kind === 'voice') {
    const lang = LANG_NAMES[language]
    return {
      model,
      system_prompt: SYSTEM_VOICE,
      prompt: `Voix off d'environ 20 à 30 secondes${lang ? `, en ${lang}` : ''}.\nIdée de l'utilisateur :\n${text}`,
      temperature: 0.8,
      max_tokens: 500,
    }
  }
  if (kind === 'brief' && showOf(show)) {
    const n = Number.isInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : null
    const names = citedNames(text, cites)
    return {
      model,
      system_prompt: longBrief(text, show) ? keepAll(systemShow(showOf(show))) : systemShow(showOf(show)),
      prompt: `${n ? `Épisode de ${n < 120 || n % 60 ? `${n} s` : `${Math.round(n / 60)} min`}.` : 'Épisode court.'}${names.length ? `\nNoms à recopier à l'identique, avec leur « @ » : ${names.map((x) => `@${x}`).join(', ')}.` : ''}\nDemande à préciser :\n${text}`,
      temperature: 0.7,
      max_tokens: longBrief(text, show) ? longTokens(text) : 300,
    }
  }
  if (kind === 'brief') {
    const secs = clipSecs(seconds) // clip animé
    const system = secs ? (format === 'pub' ? SYSTEM_BRIEF_PUB : SYSTEM_BRIEF_CLIP) : SYSTEM_BRIEF
    const n = Number.isInteger(minutes) && minutes > 0 && minutes <= 60 ? minutes : null
    return {
      model,
      system_prompt: longBrief(text) ? keepAll(system) : system,
      prompt: `${secs ? `${format === 'pub' ? 'Publicité' : 'Vidéo'} de ${secs} s, une seule séquence.` : n ? `Vidéo d'environ ${n} min.` : 'Vidéo de quelques minutes.'}\nDemande à préciser :\n${text}`,
      temperature: 0.7,
      max_tokens: longBrief(text) ? longTokens(text) : 500,
    }
  }
  return {
    model,
    system_prompt: kind === 'edit' ? SYSTEM_EDIT : SYSTEM,
    prompt: `${modelLine(kind, modelId)}\nInstruction à réécrire :\n${text}`,
    temperature: 0.7,
    max_tokens: 400,
  }
}

/** La demande d'une vidéo faceless ou d'une animation dans sa limite (`max`), coupée à la fin d'une phrase, sinon d'un mot. */
export function fitBrief(text, max = BRIEF_CHARS) {
  if (!text || text.length <= max) return text
  const head = text.slice(0, max)
  const stop = Math.max(...['.', '!', '?', '…'].map((p) => head.lastIndexOf(p)))
  if (stop > max / 2) return head.slice(0, stop + 1)
  const space = head.lastIndexOf(' ')
  return (space > 0 ? head.slice(0, space) : head).trim()
}

const QUOTES = [['"', '"'], ['«', '»'], ['“', '”']]
/** Sans les guillemets qui entourent toute la réponse, ni un guillemet resté seul au bord ; ceux d'une réplique (« dit : « Bonjour ! » ») restent. */
function unquoted(t) {
  const count = (q) => t.split(q).length - 1
  for (const [open, close] of QUOTES) {
    if (open === close ? count(open) === 2 : count(open) === count(close)) {
      if (!t.startsWith(open) || !t.endsWith(close)) continue
      // Le premier guillemet se referme-t-il seulement à la fin ? Sinon ce sont deux répliques, au début et à la fin.
      let depth = 0
      const closed = [...t].findIndex((ch, i) => { if (i > 0 && ch === close) depth -= 1; else if (ch === open) depth += 1; return depth === 0 })
      if (closed === [...t].length - 1) return t.slice(1, -1)
    } else if (open === close ? count(open) % 2 : count(open) > count(close)) {
      if (t.startsWith(open)) return t.slice(1)
      if (open === close && t.endsWith(close)) return t.slice(0, -1)
    } else if (open !== close && t.endsWith(close)) return t.slice(0, -1)
  }
  return t
}

// Annonce ajoutée par le modèle, sur la première ligne seulement : « Texte : », « Voici la version améliorée : ».
const PREFIX = /^(instruction( réécrite)?|prompt|script|texte|voix off|voici[^:\n]{0,80})[^\S\n]*:\s*/i
/**
 * Texte final : sans guillemets ni préfixe ajoutés par le modèle ; les références « @mot » oubliées sont rajoutées à la fin.
 * Rend null si la réponse est vide. `max` : longueur au plus (enhanceMax). `names` : noms cités (citedNames) ; écrit sans son « @ », un nom le retrouve sur place.
 */
export function cleanOutput(output, original, max = MAX_CHARS, names = []) {
  let t = String(output ?? '').trim()
  if (!PREFIX.test(String(original ?? '').trim())) t = t.replace(PREFIX, '') // « Voici l'histoire d'Awa : … » écrit par l'utilisateur reste
  t = unquoted(t).trim()
  if (!t) return null
  const wanted = tokensOf(original, names)
  if (names.length) {
    const kept = new Set(tokensOf(t, names))
    // Noms entiers, déjà cités ou non : « Awa » ne se cherche pas dans « @Boutique d'Awa ».
    t = t.replace(new RegExp(`@?(?<![\\p{L}\\p{N}_])(?:${names.map(escape).join('|')})(?![\\p{L}\\p{N}_])`, 'gu'), (m) => {
      if (m.startsWith('@') || kept.has(`@${m}`)) return m
      kept.add(`@${m}`)
      return `@${m}`
    })
  }
  let body = t.slice(0, max)
  for (;;) {
    const kept = tokensOf(body, names)
    const suffix = wanted.filter((tok) => !kept.includes(tok)).join(' ')
    if (!suffix) return body
    if (body.length + 1 + suffix.length <= max) return `${body} ${suffix}`
    body = body.slice(0, max - 1 - suffix.length).trimEnd() // place gardée pour les références, recomptées au tour suivant
  }
}

/** Jour UTC « AAAA-MM-JJ » du quota. */
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)
