/**
 * Pièces jointes numérotées (« @Image 1 », « @Audio 1 ») des modèles vidéo à références (Happy Wan, Seedance 2.5, Cinema Studio 4.0),
 * partagées par « Références et montage » (écran Cinéma) et « Générateur de vidéos ». Module pur, sans React ni DOM : la numérotation
 * et les rôles viennent de lib/mentions.js (`labelAttachments`, `resolveAttachments`) ; ici, ce que l'on peut joindre, les plafonds
 * du modèle et les textes qui les annoncent.
 *
 * Une pièce jointe : { id, assetId, kind } (kind : 'image' | 'video' | 'audio'), dans l'ordre d'ajout. `kind` est gardé avec elle
 * pour compter sans relire la bibliothèque.
 */
import { ATTACH_PATTERN, attachmentTokens } from './mentions.js'

const KINDS = ['image', 'video', 'audio']
const PLURAL = { image: 'images', video: 'vidéos', audio: 'audio' } // « 1 / 10 audio » : le mot reste invariable, comme à l'écran
const ONE = { image: 'image', video: 'vidéo', audio: 'audio' }
const ACCEPT = { image: 'image/*', video: 'video/*', audio: 'audio/*' }
const KIND_WORD = { image: 'Image', video: 'Vidéo', audio: 'Audio' } // comme les vignettes (lib/mentions.js)

/**
 * Ce que la bibliothèque propose pour ce modèle (« image/*,audio/* » pour Happy Wan, qui ne prend pas de vidéo). Sans références,
 * tous les types. Sert au Générateur ; Cinéma garde les vidéos, qu'il envoie vers Suite ou Modifier (voir `fromClip`).
 */
export function acceptFor(caps) {
  const r = caps?.references
  if (!r) return 'image/*,video/*,audio/*'
  return KINDS.filter((k) => r[`${k}s`] > 0).map((k) => ACCEPT[k]).join(',')
}

/**
 * Plafonds de références du modèle, moins les cases remplies qui partent aussi en références. Seedance 2.5 : avec des références,
 * l'image de départ, celle de fin et la piste audio passent après elles, comme images ou audio de référence (apps/api/src/inputs.js,
 * `seedanceRunware`), et elles comptent dans ce que reçoit le fournisseur. `files` : { start, end, audio } des cases du panneau.
 * Rend { images, videos, audios }, ou null si le modèle ne prend pas de références.
 */
export function refLimits(caps, files = {}) {
  const r = caps?.references
  if (!r) return null
  const n = refCounts(filledSlots(caps, files))
  return { images: Math.max(0, r.images - n.image), videos: r.videos, audios: Math.max(0, r.audios - n.audio) }
}

/** Les cases remplies que le modèle prend, dans l'ordre où le serveur les envoie après les références : [{ slot, kind }]. */
function filledSlots(caps, files = {}) {
  return [
    files.start && caps.startFrame !== 'none' && { slot: 'start', kind: 'image' },
    files.end && caps.endFrame && { slot: 'end', kind: 'image' },
    files.audio && caps.audioRef && { slot: 'audio', kind: 'audio' },
  ].filter(Boolean)
}

/** Nombre de pièces par type : { image, video, audio }. Accepte des pièces jointes ({ kind }) ou libellées ({ asset }). */
export function refCounts(list) {
  const n = { image: 0, video: 0, audio: 0 }
  for (const x of list) { const k = x.kind ?? x.asset?.kind; if (k in n) n[k]++ }
  return n
}

/**
 * Ajoute des assets aux pièces jointes, sans doublon (un asset déjà joint, ou deux fois dans la liste, ne l'est qu'une fois) et dans
 * les plafonds du modèle : le surplus n'est pas joint et se retrouve compté dans `refused`. `caps` null ou sans `references` : aucun
 * plafond (Cinéma, Kling). `files` : les cases remplies, qui réduisent les plafonds (voir refLimits). `makeId()` donne l'identifiant
 * d'une nouvelle pièce. `gone` : les pièces dont l'asset a disparu (voir missingAssets) ; elles ne sont plus envoyées et ne comptent
 * donc pas dans le plafond, comme dans le compteur affiché.
 * Rend { att, refused: { image, video, audio } } ; `att` est un nouveau tableau, l'ancien n'est pas modifié.
 */
export function addAttachments(att, assets, caps, makeId, files = {}, gone = []) {
  const limits = refLimits(caps, files)
  const max = limits ? { image: limits.images, video: limits.videos, audio: limits.audios } : null
  const count = refCounts(att.filter((x) => !gone.includes(x)))
  const refused = { image: 0, video: 0, audio: 0 }
  const next = [...att]
  for (const a of assets) {
    if (!KINDS.includes(a.kind) || next.some((x) => x.assetId === a.id)) continue
    if (max && count[a.kind] >= max[a.kind]) { refused[a.kind]++; continue }
    count[a.kind]++
    next.push({ id: makeId(), assetId: a.id, kind: a.kind })
  }
  return { att: next, refused }
}

/** Échange l'asset d'une pièce jointe sans changer sa place, donc son numéro (« Refaire » une image : « Image 6 » le reste). */
export function replaceAttachment(att, id, asset) {
  return att.map((x) => (x.id === id ? { ...x, assetId: asset.id, kind: asset.kind } : x))
}

/**
 * Ce que le toast dit des pièces non jointes : « Happy Wan prend 50 images au plus : 3 images non ajoutées. ». Comme `overText`, le
 * plafond annoncé est celui du modèle, et les cases remplies qui en prennent une part sont nommées : « Seedance 2.5 prend 30 images au
 * plus, dont votre image de départ : 1 image non ajoutée. ». Chaîne vide sans refus.
 */
export function refusalText(refused, caps, modelName, files = {}) {
  const limits = refLimits(caps, files)
  if (!limits) return ''
  const filled = filledSlots(caps, files)
  return KINDS.filter((k) => refused[k] > 0).map((k) => {
    const total = caps.references[`${k}s`]
    if (!total) return `${modelName} ne prend pas de ${ONE[k]} en référence.`
    const slots = filled.filter((f) => f.kind === k).map((f) => f.slot)
    const dont = total > limits[`${k}s`] && slots.length ? `, dont ${slotsName(slots)}` : ''
    return `${modelName} prend ${total} ${total > 1 ? PLURAL[k] : ONE[k]} au plus${dont} : ${refused[k]} ${refused[k] > 1 ? PLURAL[k] : ONE[k]} non ${k === 'audio' ? 'ajouté' : 'ajoutée'}${refused[k] > 1 ? 's' : ''}.`
  }).join(' ')
}

/** Compteur sous les vignettes : « 3 / 50 images · 1 / 10 audio ». Les types que le modèle ne prend pas n'y figurent pas. */
export function countLabel(caps, attached, files = {}) {
  const limits = refLimits(caps, files)
  if (!limits) return ''
  const n = refCounts(attached)
  return KINDS.filter((k) => limits[`${k}s`] > 0).map((k) => `${n[k]} / ${limits[`${k}s`]} ${PLURAL[k]}`).join(' · ')
}

/**
 * Types qui dépassent le plafond du modèle (changement de modèle : 40 images jointes avec Happy Wan, puis Seedance 2.5 qui en prend 30).
 * Les dernières pièces de ce type ne sont pas envoyées (`assignRoles` les marque « non utilisé »). Rend [{ kind, count, max, extra,
 * total, slots }] : `max` est ce qui reste aux pièces jointes, `total` le plafond du modèle, `slots` les cases remplies qui en
 * prennent une part (Seedance 2.5 : ['start']).
 */
export function overLimit(caps, attached, files = {}) {
  const limits = refLimits(caps, files)
  if (!limits) return []
  const n = refCounts(attached)
  const filled = filledSlots(caps, files)
  return KINDS.map((k) => ({
    kind: k, count: n[k], max: limits[`${k}s`], extra: n[k] - limits[`${k}s`], total: caps.references[`${k}s`],
    slots: filled.filter((f) => f.kind === k).map((f) => f.slot),
  })).filter((o) => o.extra > 0)
}

const SLOT_NAME = { start: 'votre image de départ', end: 'votre image de fin', audio: 'votre piste audio' }
const slotsName = (slots) => (slots.length > 1 ? 'vos images de départ et de fin' : SLOT_NAME[slots[0]])

/**
 * La note d'alerte de `overLimit` : « Seedance 2.5 prend 30 images au plus : les 10 dernières ne seront pas envoyées. » Quand une case
 * remplie prend une place : « Seedance 2.5 prend 30 images au plus, dont votre image de départ : les 11 dernières ne seront pas envoyées. »
 */
export function overText(over, modelName) {
  return over.map(({ kind, max, extra, total = max, slots = [] }) => {
    const fem = kind !== 'audio'
    const rest = extra > 1 ? `les ${extra} ${fem ? 'dernières' : 'derniers'} ne seront pas envoyé${fem ? 'es' : 's'}` : `${fem ? 'la dernière' : 'le dernier'} ne sera pas envoyé${fem ? 'e' : ''}`
    if (!total) return `${modelName} ne prend pas de ${ONE[kind]} en référence : ${extra > 1 ? `ces ${PLURAL[kind]} ne seront pas envoyé${fem ? 'es' : 's'}` : `${fem ? 'elle' : 'il'} ne sera pas envoyé${fem ? 'e' : ''}`}.`
    const dont = total > max && slots.length ? `, dont ${slotsName(slots)}` : ''
    return `${modelName} prend ${total} ${total > 1 ? PLURAL[kind] : ONE[kind]} au plus${dont} : ${rest}.`
  }).join(' ')
}

/**
 * Pièces jointes dont l'asset n'est plus dans la bibliothèque (supprimé dans Créations). Elles ne sont plus envoyées ni comptées,
 * mais gardent leur numéro (`attachmentTokens`, lib/mentions.js) : les suivantes ne se décalent pas, et l'écran le dit
 * (`lostText`) au lieu de faire viser une autre image aux « @Image N » sans prévenir. Elles reviennent si l'asset revient.
 */
export function missingAssets(att, pool) {
  const ids = new Set(pool.map((a) => a.id))
  return att.filter((x) => !ids.has(x.assetId))
}

/**
 * Ce que dit la bande des pièces introuvables, nommées par leur numéro (`tokens` : ['Image 1']) : « Image 1 n’est plus dans la
 * bibliothèque : cette référence n’est plus envoyée. » Chaîne vide sans elles.
 */
export function lostText(tokens) {
  if (!tokens.length) return ''
  return tokens.length > 1
    ? `${tokens.join(', ')} ne sont plus dans la bibliothèque : ces références ne sont plus envoyées.`
    : `${tokens[0]} n’est plus dans la bibliothèque : cette référence n’est plus envoyée.`
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Retire « @Image 1 » (et l'espace qui suit) d'un texte, sans toucher « @Image 12 » : une pièce retirée ne reste pas citée. */
export function dropToken(text, token) {
  return text.replace(new RegExp(`@${escape(token)}(?!\\d) ?`, 'g'), '')
}

/**
 * Le nom que garde la citation d'une case qui cesse d'être citable (case vidée, modèle sans cette case ou sans références, piste
 * audio retirée, pièces jointes qui dépassent le plafond) : « @Image 4 » devient « @Image de départ ». Laissé tel quel, son numéro
 * viserait la prochaine pièce qui le prendrait ; effacé, la phrase perdrait son sens sans prévenir. Ce nom ne ressemble à aucun
 * numéro (`ATTACH_PATTERN`) : il part tel quel, et `orphanText` le signale. Si la case redevient citable, il reprend son numéro.
 */
const SLOT_WORD = { start: 'Image de départ', end: 'Image de fin', audio: 'Piste audio' }
const CASE = 'case-' // identifiant des cases dans les numéros citables (voir `citableNumbers`)
const ORPHAN_PATTERN = Object.values(SLOT_WORD).join('|')

/**
 * Les numéros citables, dans l'ordre : les pièces jointes (introuvables comprises, qui gardent leur place), puis les cases remplies
 * qui partent en références (Seedance 2.5 : « Image 4 », l'image de départ, voir `slotRefs`), d'identifiant `case-start`,
 * `case-end`, `case-audio`. Rend [{ id, token }]. Ils dépendent des pièces, de la bibliothèque, du modèle et des cases : quand l'un
 * d'eux change, `renumber` fait suivre les citations.
 */
export function citableNumbers(att, pool, caps, files = {}) {
  const all = attachmentTokens(att, pool)
  const cases = slotRefs(caps, files, all.filter((x) => !x.missing), all.filter((x) => x.missing).map((x) => x.token))
  return [...all.map(({ id, token }) => ({ id, token })), ...cases.filter((x) => x.token).map((x) => ({ id: `${CASE}${x.slot}`, token: x.token }))]
}

/** Vrai si deux listes de `citableNumbers` diffèrent (une pièce, une case ou un numéro). */
export function numbersChanged(before, after) {
  return before.length !== after.length || before.some((x, i) => x.id !== after[i].id || x.token !== after[i].token)
}

/**
 * Renumérote les citations d'un texte quand les numéros citables changent : `before` et `after` sont les numéros avant et après
 * ([{ id, token }], voir `citableNumbers`). Une pièce ou une case qui reste suit son numéro (« @Image 3 » devient « @Image 2 ») ; une
 * pièce retirée n'est plus citée (« @Image 1 » et l'espace qui suit disparaissent) ; une case qui cesse d'être citable garde sa
 * citation sous son nom (« @Image de départ », voir `SLOT_WORD`), qui reprend un numéro quand elle redevient citable. En une seule
 * passe : « @Image 2 » devenu « @Image 1 » n'est pas renuméroté une seconde fois. Les numéros inconnus restent tels quels.
 */
export function renumber(text, before, after) {
  const now = new Map(after.map((x) => [x.id, x.token]))
  const had = new Set(before.map((x) => x.id))
  const map = new Map()
  for (const x of before) {
    if (now.has(x.id)) map.set(x.token, now.get(x.id))
    else map.set(x.token, x.id.startsWith(CASE) ? SLOT_WORD[x.id.slice(CASE.length)] : null) // seule une pièce retirée s'efface
  }
  for (const x of after) if (x.id.startsWith(CASE) && !had.has(x.id)) map.set(SLOT_WORD[x.id.slice(CASE.length)], x.token)
  return text.replace(new RegExp(`@(${ATTACH_PATTERN}|${ORPHAN_PATTERN})(?!\\d)( ?)`, 'g'), (all, tok, sp) => {
    if (!map.has(tok)) return all
    const t = map.get(tok)
    return t ? `@${t}${sp}` : ''
  })
}

/**
 * La note des citations de cases qui ne sont plus citables (« @Image de départ », voir `SLOT_WORD`) : « @Image de départ : votre
 * image de départ n’est plus envoyée comme référence, ce mot partira tel quel. » `slots` : les cases citables (`slotRefs`) ; si la
 * case l'est de nouveau (nom tapé à la main), la note donne son numéro. Chaîne vide sans elles.
 */
export function orphanText(texts, slots = []) {
  const found = Object.keys(SLOT_WORD).filter((k) => texts.some((t) => new RegExp(`@${SLOT_WORD[k]}(?!\\d)`).test(t)))
  const cite = found.map((k) => [k, slots.find((x) => x.slot === k && x.token)?.token]).filter(([, t]) => t)
  const gone = found.filter((k) => !cite.some(([c]) => c === k))
  const out = []
  if (gone.length) {
    // « vos images de départ et de fin » pour la seule paire, sinon « A, B et C » : un seul « et », avant le dernier nom.
    const names = gone.map((k) => SLOT_NAME[k])
    const who = gone.length === 2 && gone.includes('start') && gone.includes('end') ? 'vos images de départ et de fin'
      : names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0]
    out.push(gone.length > 1
      ? `${gone.map((k) => `@${SLOT_WORD[k]}`).join(', ')} : ${who} ne sont plus envoyées comme références, ces mots partiront tels quels.`
      : `@${SLOT_WORD[gone[0]]} : ${who} n’est plus envoyée comme référence, ce mot partira tel quel.`)
  }
  for (const [k, t] of cite) out.push(`@${SLOT_WORD[k]} : ${SLOT_NAME[k]} est envoyée comme ${t}, citez-la « @${t} ».`)
  return out.join(' ')
}

/** Les pièces introuvables (`lost` : ['Image 1']) encore citées dans les textes, dans l'ordre de `lost`. */
export function lostCitations(texts, lost) {
  const cited = citedTokens(texts)
  return lost.filter((t) => cited.includes(t))
}

/**
 * Ce qui bloque Générer quand une pièce introuvable est encore citée : « @Image 1 est citée mais n’est plus dans la bibliothèque :
 * retirez-la (« Retirer », dans Références) pour pouvoir générer. » Partie telle quelle, la citation viserait une autre image (chez
 * Happy Wan, « @Image 2 » envoyée devient « Image 1 ») ; la retirer en silence changerait la phrase sans prévenir. Chaîne vide sinon.
 */
export function lostCitedText(tokens) {
  if (!tokens.length) return ''
  const fem = tokens.every((t) => !t.startsWith('Audio '))
  const e = fem ? 'e' : ''
  return tokens.length > 1
    ? `${tokens.map((t) => `@${t}`).join(', ')} sont cité${e}s mais ne sont plus dans la bibliothèque : retirez-les (« Retirer », dans Références) pour pouvoir générer.`
    : `@${tokens[0]} est cité${e} mais n’est plus dans la bibliothèque : retirez-${fem ? 'la' : 'le'} (« Retirer », dans Références) pour pouvoir générer.`
}

/** Citations « @Image 1 » présentes dans les textes, dans l'ordre et sans doublon (sans le « @ »). */
export function citedTokens(texts) {
  const re = new RegExp(`@(${ATTACH_PATTERN})(?!\\d)`, 'g')
  const out = []
  for (const t of texts) for (const m of t.matchAll(re)) if (!out.includes(m[1])) out.push(m[1])
  return out
}

/**
 * Modèle sans références choisi alors que des pièces sont jointes : elles restent en mémoire, cachées et non envoyées, et reviennent
 * avec un modèle à références. Rend le texte du toast (« Vos 4 références sont gardées : ce modèle ne les utilise pas. ») ou ''.
 */
export function keptText(att, caps) {
  if (caps?.references || !att.length) return ''
  return att.length > 1 ? `Vos ${att.length} références sont gardées : ce modèle ne les utilise pas.` : 'Votre référence est gardée : ce modèle ne l’utilise pas.'
}

/**
 * Note sous le texte : « @Image 1, @Image 2 : ce modèle ne prend pas de références, ces mots partiront tels quels. », ou ''. `why` :
 * la raison, si ce n'est pas le modèle (« Modifier la vidéo » ne prend pas de références, même avec Seedance 2.5).
 */
export function strayText(texts, why = 'ce modèle ne prend pas de références') {
  const t = citedTokens(texts)
  if (!t.length) return ''
  return `${t.map((x) => `@${x}`).join(', ')} : ${why}, ${t.length > 1 ? 'ces mots partiront tels quels' : 'ce mot partira tel quel'}.`
}

/**
 * Seedance 2.5 : les cases remplies qui partent en références, avec le numéro qu'elles prennent après les pièces jointes envoyées
 * (apps/api/src/inputs.js, `seedanceRunware` : images jointes, puis départ, puis fin ; audios joints, puis la piste). Elles ne le font
 * que s'il y a des références, c'est-à-dire une pièce jointe envoyée ou la piste audio (même règle que `hasRefs`) : sans elles, Départ
 * et Fin restent la première et la dernière image.
 * Rend [{ slot: 'start' | 'end' | 'audio', kind, n, token }] : « @Image 4 » (`token`, le numéro affiché) cite l'image de départ,
 * réécrite « @Image4 » (`n`, son rang parmi les images envoyées) par `cited` de `resolveAttachments`. `lost` : les numéros des pièces
 * introuvables (['Image 1'], voir missingAssets) ; elles gardent leur numéro sans être envoyées, si bien que le numéro affiché suit
 * le plus grand des vignettes, et le rang envoyé, les seules pièces présentes. `token` est null quand les pièces jointes de ce type
 * dépassent déjà le plafond : le numéro tomberait sur une vignette « non utilisée ».
 */
export function slotRefs(caps, files, attached, lost = []) {
  const limits = refLimits(caps, files)
  if (!limits) return []
  const filled = filledSlots(caps, files)
  const n = refCounts(attached)
  const sent = { image: Math.min(n.image, limits.images), video: Math.min(n.video, limits.videos), audio: Math.min(n.audio, limits.audios) }
  const hasRefs = sent.image + sent.video + sent.audio > 0 || filled.some((f) => f.slot === 'audio')
  if (!hasRefs) return []
  const gap = (k) => lost.filter((t) => t.startsWith(`${KIND_WORD[k]} `)).length
  const next = { image: sent.image, audio: sent.audio }
  const shown = { image: n.image + gap('image'), audio: n.audio + gap('audio') }
  return filled.map(({ slot, kind }) => {
    const num = ++next[kind]
    const label = ++shown[kind]
    return { slot, kind, n: num, token: n[kind] > limits[`${kind}s`] ? null : `${KIND_WORD[kind]} ${label}` }
  })
}

/**
 * La note des cases remplies qui partent en références (voir `slotRefs`) : « Avec des références, votre image de départ est envoyée
 * comme Image 4. Retirez-la ou citez-la. » Avec une piste audio et sans pièce jointe, c'est elle qui fait passer l'image de départ en
 * référence : « Avec une piste audio, votre image de départ est envoyée comme Image 1, … ». Quand les pièces jointes dépassent déjà le
 * plafond, pas de numéro : « … après vos 29 images de référence ». Chaîne vide sinon (ni pièce jointe ni image dans une case : la
 * piste audio seule reste la piste audio).
 */
export function slotNote(caps, files, attached, lost = []) {
  const list = slotRefs(caps, files, attached, lost)
  const limits = refLimits(caps, files)
  const n = refCounts(attached)
  const withAtt = Math.min(n.image, limits?.images ?? 0) + Math.min(n.video, limits?.videos ?? 0) + Math.min(n.audio, limits?.audios ?? 0) > 0
  if (!list.length || (!withAtt && !list.some((x) => x.kind === 'image'))) return ''
  const parts = list.map((x, i) => {
    const what = i === 0 ? `${SLOT_NAME[x.slot]} est envoyée` : SLOT_NAME[x.slot]
    const max = limits[`${x.kind}s`]
    return x.token ? `${what} comme ${x.token}` : `${what} après vos ${max} ${max > 1 ? PLURAL[x.kind] : ONE[x.kind]} de référence`
  })
  const many = list.length > 1
  const end = list.every((x) => x.token) ? (many ? 'Retirez-les ou citez-les.' : 'Retirez-la ou citez-la.')
    : `Retirez-${many ? 'les' : 'la'}, ou retirez des références pour pouvoir ${many ? 'les' : 'la'} citer.`
  return `${withAtt ? 'Avec des références' : 'Avec une piste audio'}, ${parts.join(', ')}. ${end}`
}
