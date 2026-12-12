/**
 * « Créer les références avec l’IA » : logique pure du parcours, sans React ni DOM. L'IA lit le scénario (POST /enhance, kind
 * 'refs', gratuit), propose au plus 6 références (personnages, lieux, objets), puis chaque référence cochée part comme une image
 * ordinaire (job `kind: 'image'`, Nano Banana 2 en 1K, débitée et remboursable seule) et se joint à son arrivée (« @Image 6 »).
 * L'état (proposition, file, arrivée) vit dans lib/useRefsAI.js ; ici, les règles et les textes, testés seuls.
 *
 * Les modèles à références ont tous un seul plan (`multiShot: false`) : on lit un seul texte, et les lignes de distribution
 * (« @Image 6 : Awa, la vendeuse de beignets… ») vont toutes en tête de ce texte.
 *
 * Une carte de la proposition :
 *   { id, kind: 'character' | 'place' | 'object', name, role, prompt, describe, checked,
 *     state: 'idle' | 'queued' | 'sending' | 'making' | 'ready' | 'failed' | 'canceled',
 *     jobId?, assetId?, token?, held?, refund?, error?, tries, replaces? }
 * `held` : où est l'image prête quand elle n'est pas jointe ou pas visible ('full' : plafond atteint, elle est dans Créations ;
 * 'kept' : jointe mais gardée pour un modèle à références ; 'hidden' : jointe, cachée par la vidéo à refaire ; 'away' : arrivée après
 * un changement d'outil ou de vidéo à refaire, elle n'est pas jointe et reste dans Créations).
 * `replaces` : la pièce jointe que « Refaire » remplacera à l'arrivée (elle garde son numéro, voir `replaceAttachment`).
 */
import { IMAGE_MODELS, MAX_REFS, REF_COST, REF_MODEL, REF_RES, findModel } from '@studio/catalog'
import { REF_IMAGE_RULES, REFS_CHARS } from '@studio/catalog/text'
import { ATTACH_PATTERN } from './mentions.js'
import { refCounts } from './attachments.js'

export { MAX_REFS, REF_COST }

/** Préfixe du nom de nos images (« Référence · Awa ») : on le retrouve dans Créations, et on le retire des noms envoyés à l'IA. */
export const REF_PREFIX = 'Référence · '
/** Jobs du compte en même temps (`MAX_ACTIVE_JOBS` de l'API) et images du lot en même temps : de la place reste pour la vidéo. */
export const MAX_ACTIVE = 6
export const CONCURRENCY = 3
/** Refus « trop de générations en cours » : la carte repart au plus 3 fois, puis passe en échec. */
export const MAX_TRIES = 3
/** Longueur de la description d'une carte, modifiable dans « Modifier la description ». */
export const PROMPT_MAX = 1200

const IN_FLIGHT = ['queued', 'sending', 'making']
const fr = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) // comme `jetons()` (lib/jobs.jsx)
const cauris = (n) => `${fr(n)} cauri${n >= 2 ? 's' : ''}` // comme `jetonLabel()` : « 1 cauri », « 2,9 cauris »
const tenth = (n) => Math.round(n * 10) / 10
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

export const KIND_LABEL = { character: 'Personnage', place: 'Lieu', object: 'Objet' }

/**
 * Format de l'image d'une référence : un personnage en pied (9:16), un objet au carré (1:1), un lieu au format de la vidéo. « auto »
 * (Happy Wan au départ) ou un format inconnu donnent 16:9. Calculé à l'envoi de chaque image, avec le format de la vidéo à ce moment.
 */
export function refRatio(kind, videoRatio) {
  if (kind === 'character') return '9:16'
  if (kind === 'object') return '1:1'
  const ratios = findModel(IMAGE_MODELS, REF_MODEL).caps.ratios
  return videoRatio && videoRatio.toLowerCase() !== 'auto' && ratios.includes(videoRatio) ? videoRatio : '16:9'
}

/** « Portrait 9:16 », « Paysage 16:9 », « Carré ». */
export function ratioLabel(ratio) {
  const [w, h] = String(ratio).split(':').map(Number)
  if (!w || !h || w === h) return 'Carré'
  return `${w > h ? 'Paysage' : 'Portrait'} ${ratio}`
}

const sentence = (s) => (s && !/[.!?…]$/.test(s) ? `${s}.` : s)

/**
 * Consigne envoyée pour l'image : la description de la carte, l'ambiance commune, puis les règles fixes (`REF_IMAGE_RULES`), redites
 * à chaque image même si la description a été modifiée. Chaque partie finit par un point ; jamais de double espace.
 */
export function refImagePrompt(item, look) {
  return [item.prompt, look, REF_IMAGE_RULES].map(oneLine).filter(Boolean).map(sentence).join(' ')
}

/** Prix d'un lot : nombre d'images × REF_COST, au dixième (comme les cauris partout ailleurs). */
export const refsCost = (items) => tenth(items.length * REF_COST)

/** Les cartes que le bouton payant met en file : cochées et jamais lancées. Un second appui ne relance donc rien. */
export const toLaunch = (items) => items.filter((x) => x.checked && x.state === 'idle')

/** « 4 images · 11,6 cauris », sous les cartes. */
export function totalText(items) {
  const n = items.length
  return `${n} image${n > 1 ? 's' : ''} · ${cauris(refsCost(items))}`
}

/** Le bouton payant : « Créer 4 images · 11,6 cauris ». Aucune cochée : la raison, écrite sous le bouton éteint. */
export function launchText(items) {
  const list = toLaunch(items)
  return list.length ? { ok: true, label: `Créer ${totalText(list)}`, why: '' } : { ok: false, label: 'Créer les images', why: 'Cochez au moins une référence.' }
}

/** Vrai tant qu'une carte du lot est en file, en envoi ou en création : « Arrêter » remplace le bouton payant. */
export const batchActive = (items) => (items ?? []).some((x) => IN_FLIGHT.includes(x.state))

/**
 * Cartes à envoyer maintenant, dans l'ordre : seulement des cartes `queued`, jamais une carte déjà `sending`. Au plus `conc` images
 * du lot en même temps (`sending` et `making`), et au plus `max` jobs actifs sur le compte. `active` : les jobs IN_QUEUE ou
 * IN_PROGRESS du compte (`useJobs().jobs`), ceux du lot compris ; les cartes `sending` s'y ajoutent, leur job n'y est peut-être pas
 * encore (on envoie au pire moins, jamais plus).
 */
export function nextToSend(items, active, max = MAX_ACTIVE, conc = CONCURRENCY) {
  const sending = items.filter((x) => x.state === 'sending').length
  const flying = sending + items.filter((x) => x.state === 'making').length
  const free = Math.max(0, Math.min(conc - flying, max - active - sending))
  return items.filter((x) => x.state === 'queued').slice(0, free)
}

/** Places d'image restantes pour le modèle : son plafond (ou `limits`, réduit par les cases remplies) moins les images jointes. */
export function refsRoom(caps, attached, limits) {
  const max = limits?.images ?? caps?.references?.images ?? 0
  return Math.max(0, max - refCounts(attached).image)
}

/**
 * Le bouton « Créer les références avec l’IA » peut-il partir ? Rend { ok, why } ; `why` s'écrit sous le bouton éteint.
 * `busy` : un lot est en file ou en création (une nouvelle proposition ferait perdre le suivi d'images payées) ; `hasIn` : une
 * vidéo à refaire est suivie (Cinéma), ses entrées sont fixes. `limits` : plafonds réduits par les cases remplies (Seedance 2.5).
 */
export function canPropose({ text, caps, attached = [], busy = false, hasIn = false, limits }) {
  if (!caps?.references) return { ok: false, why: 'Ce modèle ne prend pas d’images de référence.' }
  if (hasIn) return { ok: false, why: 'Indisponible avec une vidéo à refaire : ses entrées sont fixes.' }
  if (busy) return { ok: false, why: 'Attendez la fin des images en cours.' }
  const n = String(text ?? '').trim().length
  if (n < REFS_CHARS.min) return { ok: false, why: 'Écrivez d’abord votre scénario dans le plan.' }
  if (n > REFS_CHARS.max) return { ok: false, why: `Scénario trop long : ${REFS_CHARS.max.toLocaleString('fr-FR')} caractères au plus.` }
  if (!refsRoom(caps, attached, limits)) return { ok: false, why: `Limite atteinte : ${limits?.images ?? caps.references.images} images.` }
  return { ok: true, why: '' }
}

/** Le nom d'une image jointe tel que l'IA le lit : sans notre préfixe « Référence · », sur une ligne, 60 caractères au plus. */
export const plainName = (name) => oneLine(String(name ?? '').startsWith(REF_PREFIX) ? name.slice(REF_PREFIX.length) : name).slice(0, 60)

/**
 * Corps de POST /enhance pour une proposition : { kind: 'refs', modelId, text, ratio, have: { images, audios }, existing }.
 * `existing` : les noms des images déjà jointes (20 au plus, sans doublon), pour ne pas les proposer de nouveau.
 */
export function proposeBody({ text, model, ratio, attached = [] }) {
  const n = refCounts(attached)
  const existing = []
  for (const x of attached) {
    if ((x.asset?.kind ?? x.kind) !== 'image') continue
    const name = plainName(x.asset?.name)
    if (name && !existing.some((e) => e.toLowerCase() === name.toLowerCase())) existing.push(name)
  }
  return { kind: 'refs', modelId: model.id, text: String(text ?? '').trim(), ratio, have: { images: n.image, audios: n.audio }, existing: existing.slice(0, 20) }
}

/**
 * Proposition à afficher, à partir de la réponse de l'API : { look, skipped, act, text, items }. `act` : le compteur de la session
 * (une réponse revenue après un changement de modèle, d'outil ou de texte est signalée, voir `staleProposal`) ; `text` : le texte
 * envoyé. Toutes les cartes sont cochées, au plus MAX_REFS.
 */
export function makeProposal(res, { act, text } = {}) {
  const items = (res?.refs ?? []).slice(0, MAX_REFS).map((r, i) => ({
    id: `ref-${act ?? 0}-${i}`, kind: r.kind, name: oneLine(r.name), role: oneLine(r.role), prompt: String(r.prompt ?? '').slice(0, PROMPT_MAX),
    describe: oneLine(r.describe), checked: true, state: 'idle', tries: 0,
  }))
  return { look: oneLine(res?.look), skipped: res?.skipped ?? [], act, text, items }
}

/** Vrai si la proposition a été faite pour un autre texte ou une autre session : « Proposée pour une version précédente du plan ». */
export const staleProposal = (proposal, { act, text }) => Boolean(proposal) && (proposal.act !== act || proposal.text !== String(text ?? '').trim())

/** Titre du bloc : « Références proposées (5) ». */
export const proposalTitle = (n) => `Références proposées (${n})`

/** Annonce de la zone `status` : « 5 références proposées. » ; rien trouvé : la consigne B6. */
export function proposedText(n) {
  if (!n) return 'Aucune référence à créer dans ce texte. Décrivez qui apparaît et où.'
  return n > 1 ? `${n} références proposées.` : '1 référence proposée.'
}

/** Personnes réelles écartées par l'IA : « Nous ne créons pas l’image de personnes réelles (Youssou N’Dour). … », ou ''. */
export function skippedText(skipped = []) {
  const names = skipped.filter((s) => s.reason === 'real_person').map((s) => oneLine(s.name)).filter(Boolean)
  if (!names.length) return ''
  return `Nous ne créons pas l’image de personnes réelles (${names.join(', ')}). Joignez une photo dont vous avez les droits, ou inventez un personnage.`
}

/** Case à cocher : « Créer l’image de Awa (Personnage) ». */
export const checkLabel = (item) => `Créer l’image de ${item.name} (${KIND_LABEL[item.kind]})`

/**
 * Ce que l'on passe à `submit` pour l'image d'une carte : un job `image` ordinaire, nommé « Référence · Awa », au format calculé
 * maintenant (`videoRatio` : le format de la vidéo à l'envoi).
 */
export function refJob(item, { look, videoRatio } = {}) {
  const ratio = refRatio(item.kind, videoRatio)
  const prompt = refImagePrompt(item, look)
  const model = findModel(IMAGE_MODELS, REF_MODEL)
  return {
    kind: 'image', title: `${REF_PREFIX}${item.name}`, prompt, cost: REF_COST, count: 1, meta: `${model.name} · ${ratio}`,
    live: { kind: 'image', modelId: REF_MODEL, prompt, resolution: REF_RES, ratio, count: 1 },
  }
}

/** Met des cartes en file (`ids`), sans toucher aux autres ; seules les cartes `idle` cochées, `failed` ou `canceled` y vont. */
export function enqueue(items, ids) {
  return items.map((x) => (ids.includes(x.id) && (x.state === 'idle' || x.state === 'failed' || x.state === 'canceled')
    ? { ...x, state: 'queued', error: undefined, refund: undefined, tries: 0 } : x))
}

/**
 * « Refaire » une carte prête : une nouvelle image avec la même description (ou celle modifiée). La pièce jointe actuelle
 * (`attId`) est gardée en `replaces` : à l'arrivée, `replace(attId, asset)` met la nouvelle image à sa place, avec son numéro.
 * Une carte qui n'est pas prête ne change pas (« Refaire » est éteint pendant la création).
 */
export function redo(items, id, attId) {
  return items.map((x) => (x.id === id && x.state === 'ready' ? { ...x, state: 'queued', replaces: attId ?? x.replaces, tries: 0, error: undefined, held: undefined } : x))
}

/**
 * Refus « trop de générations en cours » (échec `busy`, rien de débité) : la carte retourne en file, au plus MAX_TRIES fois, puis
 * passe en échec.
 */
export function afterBusy(item, tries = MAX_TRIES) {
  const n = (item.tries ?? 0) + 1
  return n >= tries ? { ...item, state: 'failed', error: 'busy', tries: n, refund: 0 } : { ...item, state: 'queued', tries: n }
}

/** Solde insuffisant : la pompe s'arrête et les cartes en file redeviennent à lancer (rien n'est payé). */
export const unqueue = (items) => items.map((x) => (x.state === 'queued' ? { ...x, state: 'idle' } : x))

/**
 * « Arrêter les images en attente » : rend { drop, cancel }. `drop` : les cartes en file chez nous, jamais parties (rien n'est
 * payé), qui passent « Annulée ». `cancel` : les jobs encore IN_QUEUE d'après le dernier suivi, remboursés si l'annulation aboutit.
 * Un job IN_PROGRESS n'est jamais annulé : il serait payé sans être livré ; l'image continue et se joint à l'arrivée. L'état local
 * peut dater de 2 s : l'annulation part avec `queued` (`cancel(id, { queued: true })`), et le serveur, qui relit l'état chez le
 * fournisseur, laisse continuer une image déjà commencée.
 */
export function stopTargets(items, jobs) {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  return {
    drop: items.filter((x) => x.state === 'queued').map((x) => x.id),
    cancel: items.filter((x) => x.state === 'making' && x.jobId && byId.get(x.jobId)?.status === 'IN_QUEUE').map((x) => x.jobId),
  }
}

/**
 * État d'une carte, en texte (jamais la couleur seule) : « En attente », « Création… », « Prête · Image 6 », « Échec · 2,9 cauris
 * remboursés », « Annulée ». `max` : le plafond d'images du modèle, pour une image prête qui n'a pas pu être jointe.
 */
export function stateText(item, { max = 50 } = {}) {
  switch (item.state) {
    case 'queued': return 'En attente'
    case 'sending':
    case 'making': return 'Création…'
    case 'ready':
      if (item.held === 'full') return `Prête, mais la limite de ${max} images est atteinte : elle est dans Créations.`
      if (item.held === 'kept') return 'Prête · gardée pour un modèle à références'
      if (item.held === 'away') return 'Prête · dans Créations'
      if (item.held === 'hidden') return `Prête · ${item.token ? `${item.token}, ` : ''}jointe : visible quand vous quittez la vidéo à refaire`
      return item.token ? `Prête · ${item.token}` : 'Prête'
    case 'failed':
      if (item.refund > 0) return `Échec · ${cauris(item.refund)} remboursé${item.refund >= 2 ? 's' : ''}`
      return item.error === 'lost' ? 'Échec' : 'Échec · rien n’a été débité' // introuvable : débit et remboursement inconnus
    case 'canceled': return 'Annulée'
    default: return ''
  }
}

/**
 * Une carte telle que le bloc la montre : une image prête et jointe (`token`, son numéro dans les pièces jointes) se lit dans la
 * situation du moment, jamais dans ce qu'on a noté à son arrivée : vidéo à refaire suivie (`hasIn`) → 'hidden' ; modèle sans
 * références → 'kept' ; sinon jointe et visible. Pas jointe : seuls 'full' et 'away' restent (« Joindre » est proposé).
 */
export function cardView(item, { token, hasIn = false, references = true } = {}) {
  if (item.state !== 'ready') return { ...item, token: undefined }
  if (!token) return { ...item, token: undefined, held: item.held === 'full' || item.held === 'away' ? item.held : undefined }
  return { ...item, token, held: hasIn ? 'hidden' : references ? undefined : 'kept' }
}

/** Annonce d'une image prête : « Image 2 sur 4 prête : Awa, jointe comme Image 6. » */
export const readyStatus = (done, total, item) => `Image ${done} sur ${total} prête : ${item.name}${item.token ? `, jointe comme ${item.token}` : ''}.`

/** Fin du lot : « 4 références prêtes et jointes. » */
export const doneText = (n) => (n > 1 ? `${n} références prêtes et jointes.` : '1 référence prête et jointe.')

/**
 * Lignes de distribution à ajouter en tête du plan, une par image prête et jointe, dans l'ordre des numéros : la phrase de l'IA
 * (`describe`) où `[[ref]]` devient « @Image 6 ». Sans `[[ref]]`, elle est préfixée ; sans phrase, « @Image 6 : Awa, rôle. ».
 * `attached` : les pièces libellées ([{ id, asset, token }]) ; une carte se retrouve par son asset (`assetId`).
 */
export function castLines(items, attached) {
  const out = []
  for (const a of attached) {
    const item = items.find((x) => x.state === 'ready' && x.assetId && x.assetId === a.asset?.id)
    if (!item) continue
    const tag = `@${a.token}`
    const d = oneLine(item.describe)
    const line = d.includes('[[ref]]') ? d.replaceAll('[[ref]]', tag) : d ? `${tag} : ${d}` : `${tag} : ${[item.name, item.role].filter(Boolean).join(', ')}.`
    out.push(line)
  }
  return out
}

const castRe = (token) => new RegExp(`^[ \\t]*@${token}(?!\\d)`, 'm')
const leadToken = (line) => line.match(new RegExp(`^@(${ATTACH_PATTERN})(?!\\d)`))?.[1]
const anyToken = (line) => line.match(new RegExp(`@(${ATTACH_PATTERN})(?!\\d)`))?.[1]
/** Ligne déjà citée : son numéro commence une ligne du texte ; pour une phrase où il est au milieu (« Awa (@Image 6), … »), il y figure. */
const cited = (line, text) => {
  const lead = leadToken(line)
  if (lead) return castRe(lead).test(text)
  const t = anyToken(line)
  return Boolean(t) && new RegExp(`@${t}(?!\\d)`).test(text)
}

/**
 * Ajoute les lignes de distribution en tête du texte. Idempotent : une ligne dont le numéro (« @Image 6 ») commence déjà une ligne
 * du texte n'est pas rajoutée (on ne compare pas la phrase, que l'utilisateur a pu retoucher) ; une phrase où le numéro est au
 * milieu (« Awa (@Image 6), … ») ne l'est pas si le numéro figure déjà dans le texte. Le scénario n'est jamais réécrit
 * ni tronqué : si le texte dépasserait la limite du fournisseur, rien n'est ajouté.
 * `limit(text)` rend { max, over } (`promptLimit` sur le texte tel qu'il part, voir lib/promptLimit.js) ; null : pas de limite.
 * Rend { text, added, undo } ou { error }. `undo(current)` rend le texte d'avant si personne ne l'a touché entre-temps, sinon null.
 */
export function applyCast(text, lines, limit) {
  const before = String(text ?? '')
  const added = lines.filter((l) => !cited(l, before))
  if (!added.length) return { text: before, added: 0, undo: () => null }
  const sep = !before.trim() ? '' : leadToken(before.trimStart()) ? '\n' : '\n\n' // au-dessus d'une distribution déjà citée : une ligne
  const after = `${added.join('\n')}${sep}${before.trim() ? before : ''}`
  const l = limit?.(after)
  if (l?.over) return { error: `Le plan dépasserait ${l.max.toLocaleString('fr-FR')} caractères : raccourcissez-le, ou citez les images à la main.` }
  return { text: after, added: added.length, undo: (current) => (current === after ? before : null) }
}

const PROPOSE_ERRORS = {
  daily_failures: 'Trop de propositions ont échoué aujourd’hui. Revenez demain.',
  busy: 'Une autre proposition est en cours. Réessayez dans un instant.',
  moderation: 'Ce scénario ne peut pas être traité.',
  not_enhanceable: 'Ce modèle ne prend pas d’images de référence.',
  provider: 'La proposition n’a pas abouti. Réessayez.',
  account_blocked: 'Votre compte est suspendu. Contactez le support.',
  refs_not_allowed: 'Cette fonction n’est pas encore ouverte à votre compte.',
  unreachable: 'Impossible de joindre le studio. Vérifiez votre connexion, puis réessayez.',
}

const codeOf = (err) => (typeof err === 'string' ? err : err?.status === 0 ? 'unreachable' : err?.body?.error ?? err?.message)

/**
 * Message d'un échec de la proposition (POST /enhance, kind 'refs'). `err` : le code, ou l'`ApiError` (son corps donne `min`, `max`,
 * `limit`). `extra` : { length } (le texte envoyé, pour `invalid_text`), { limit } (propositions par jour, pour `daily_limit`).
 */
export function errorText(err, extra = {}) {
  const code = codeOf(err)
  const d = { ...(typeof err === 'string' ? {} : err?.body), ...extra }
  if (code === 'invalid_text') {
    const max = d.max ?? REFS_CHARS.max
    return d.length > max ? `Scénario trop long : ${max.toLocaleString('fr-FR')} caractères au plus.` : 'Écrivez au moins une phrase de scénario.'
  }
  if (code === 'no_room') return Number.isFinite(d.max) ? `Limite atteinte : ${d.max} images.` : 'Limite d’images atteinte.'
  if (code === 'daily_limit') {
    const n = d.limit ?? d.max
    return Number.isFinite(n) ? `Limite du jour atteinte : ${n} proposition${n > 1 ? 's' : ''}. Revenez demain.` : 'Limite du jour atteinte. Revenez demain.'
  }
  return PROPOSE_ERRORS[code] ?? PROPOSE_ERRORS.provider
}

/**
 * Message d'un échec d'image, d'après `job.failure` (voir FAILURES, lib/jobs.jsx). `extra.missing` : les cauris qui manquent
 * (`insufficient`) ; `extra.refund` : les cauris rendus. Le remboursement n'est annoncé que s'il a eu lieu (`stateText` dit le reste).
 */
export function imageErrorText(failure, extra = {}) {
  if (failure === 'moderation') return 'Description refusée : modifiez-la. Rien n’a été débité.'
  if (failure === 'insufficient') return Number.isFinite(extra.missing) ? `Solde insuffisant : il manque ${cauris(extra.missing)}.` : 'Solde insuffisant.'
  if (failure === 'busy') return 'Trop de générations en cours. Réessayez dans un instant.'
  if (failure === 'unreachable' || failure === 'auth') return 'L’image n’a pas pu partir. Rien n’a été débité : réessayez.'
  if (failure === 'blocked') return 'Votre compte est suspendu. Contactez le support.'
  if (failure === 'lost') return 'Le service n’a pas gardé trace de cette image. Vérifiez votre solde et votre historique avant de réessayer.'
  return extra.refund > 0 ? 'L’image n’a pas pu être créée. Vous avez été remboursé.' : 'L’image n’a pas pu être créée.'
}

// Échecs qu'un nouvel essai à l'identique ne corrige pas (`retry: false` de FAILURES, lib/jobs.jsx) ; la modération, elle, se
// corrige en modifiant la description de la carte.
const FINAL = ['blocked', 'rejected', 'media', 'too_long', 'duration', 'too_expensive']

/** « Réessayer » est-il proposé pour cette carte ? Une carte annulée oui ; une carte en échec, sauf pour un échec définitif. */
export const canRetry = (item) => item.state === 'canceled' || (item.state === 'failed' && !FINAL.includes(item.error))
